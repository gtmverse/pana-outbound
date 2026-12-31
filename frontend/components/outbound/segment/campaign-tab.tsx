/**
 * Campaign tab: what this segment is and how it runs: name, channels, offer,
 * the customer's problem, targeting, booking link, budget and forecast.
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  AlertCircle,
  Building2,
  CalendarDays,
  Check,
  Crosshair,
  Gauge,
  Linkedin,
  Mail,
  Package,
  PenLine,
  Send,
  Settings2,
  Type,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BudgetFields, describeBudget } from "@/components/outbound/outbound-ui";
import { AgentAvatar } from "@/components/outbound/agents";
import { AudienceRulesCard } from "@/components/outbound/audience-rules";
import { workspacePath } from "@/lib/workspacePath";
import { websiteHost } from "@/lib/segmentGroups";
import { cn } from "@/lib/utils";
import {
  EMPTY_BUDGET,
  MODE_LABEL,
  errorMessage,
  formatCredits,
  outbound,
  type Campaign,
  type CampaignBudget,
  type CampaignEstimate,
  type SegmentInsights,
} from "@/lib/outbound";
import { Block, Country, card, label } from "./shared";

/** "51,200" → "51–200"; "10001," → "10,001+". */
function sizeRange(r: string): string {
  const [lo, hi] = r.split(",").map((x) => x.trim());
  const n = (x: string) => Number(x).toLocaleString();
  if (lo && hi) return `${n(lo)}–${n(hi)}`;
  if (lo) return `${n(lo)}+`;
  return r;
}

function Chips({ items, render }: { items: string[]; render?: (s: string) => ReactNode }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((s) => (
        <span
          key={s}
          className="inline-flex items-center rounded-lg border border-gray-200/80 bg-gray-50 px-2 py-0.5 text-xs text-gray-800 dark:border-border dark:bg-muted dark:text-foreground"
        >
          {render ? render(s) : s}
        </span>
      ))}
    </div>
  );
}

function ChannelRow({
  icon,
  name,
  on,
  detail,
  action,
}: {
  icon: ReactNode;
  name: string;
  on: boolean;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", on ? "bg-primary/10 text-primary" : "bg-gray-100 text-gray-400 dark:bg-muted")}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-gray-950 dark:text-foreground">{name}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      {action}
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-[11px] font-medium",
          on ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-gray-100 text-gray-500 dark:bg-muted",
        )}
      >
        {on ? "On" : "Off"}
      </span>
    </div>
  );
}

function NameField({ workspaceId, campaign, canEdit, onUpdated }: { workspaceId: string; campaign: Campaign; canEdit: boolean; onUpdated: (c: Campaign) => unknown }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(campaign.name);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const name = draft.trim();
    if (!name || name === campaign.name) return setEditing(false);
    setSaving(true);
    try {
      await onUpdated(await outbound.updateCampaign(workspaceId, campaign.id, { name }));
      setEditing(false);
      toast.success("Renamed");
    } catch (err) {
      toast.error(errorMessage(err, "Could not rename the segment"));
    } finally {
      setSaving(false);
    }
  };
  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="flex items-center gap-2"
      >
        <input
          autoFocus
          value={draft}
          maxLength={255}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
          aria-label="Segment name"
          className="h-10 flex-1 rounded-xl border border-primary/40 bg-white px-3 text-sm outline-none ring-4 ring-primary/10 dark:bg-card"
        />
        <Button type="submit" size="icon" className="h-9 w-9" disabled={saving} aria-label="Save name">
          <Check className="h-4 w-4" />
        </Button>
        <Button type="button" size="icon" variant="ghost" className="h-9 w-9" onClick={() => setEditing(false)} aria-label="Cancel">
          <X className="h-4 w-4" />
        </Button>
      </form>
    );
  }
  return (
    <div className={cn(card, "flex items-center justify-between gap-3 px-4 py-2.5")}>
      <span className="truncate text-sm font-medium text-gray-950 dark:text-foreground">{campaign.name}</span>
      {canEdit ? (
        <button
          type="button"
          onClick={() => {
            setDraft(campaign.name);
            setEditing(true);
          }}
          aria-label="Rename segment"
          className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-muted"
        >
          <PenLine className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

export function CampaignTab({
  workspaceId: ws,
  campaign,
  estimate,
  seller,
  emailSteps,
  canEdit,
  onUpdated,
  onOpenSequence,
}: {
  workspaceId: string;
  campaign: Campaign;
  estimate?: CampaignEstimate;
  /** The company this segment writes as (from its website's setup run, else the profile). */
  seller?: SegmentInsights["seller"];
  /** How many emails the sequence has (undefined while loading). */
  emailSteps?: number;
  canEdit: boolean;
  onUpdated: (c: Campaign) => unknown;
  onOpenSequence: () => void;
}) {
  const { data: icp } = useSWR(["outbound-icp", ws, campaign.icp], () => outbound.getIcp(ws, campaign.icp), { shouldRetryOnError: false });
  const { data: profile } = useSWR(["outbound-company-profile", ws], () => outbound.getCompanyProfile(ws), { shouldRetryOnError: false });
  const [editingBudget, setEditingBudget] = useState(false);
  const [budget, setBudget] = useState<CampaignBudget>(EMPTY_BUDGET);
  const [saving, setSaving] = useState(false);

  const saveBudget = async () => {
    setSaving(true);
    try {
      await onUpdated(await outbound.updateCampaign(ws, campaign.id, { budget }));
      setEditingBudget(false);
      toast.success("Budget updated");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the budget"));
    } finally {
      setSaving(false);
    }
  };

  const f = icp?.filters;
  const locations = [...new Set([...(f?.organization_locations ?? []), ...(f?.person_locations ?? [])])];
  const steps = campaign.channel_steps ?? [];
  const emailOn = Boolean(campaign.email_sequence) || steps.some((s) => s.channel === "email") || steps.length === 0;
  const linkedinOn = Boolean(campaign.linkedin_sequence) || steps.some((s) => s.channel === "linkedin");
  const liSteps = steps.filter((s) => s.channel === "linkedin").length;
  const fromProject = Boolean(seller?.from_project);
  const offering = seller ? seller.offering : profile?.offering;
  const pains = icp?.persona?.pains?.filter(Boolean) ?? [];
  const editTargeting = canEdit ? (
    <Link href={workspacePath(ws, "/settings/icp")} className="text-xs font-medium text-primary hover:underline">
      Edit
    </Link>
  ) : null;

  return (
    <div className="space-y-7">
      <Block icon={<Type />} title="Segment name">
        <NameField workspaceId={ws} campaign={campaign} canEdit={canEdit} onUpdated={onUpdated} />
      </Block>

      <Block icon={<Send />} title="Channels">
        <div className={cn(card, "divide-y divide-gray-100 dark:divide-border")}>
          <ChannelRow
            icon={<Mail className="h-4 w-4" />}
            name="Email"
            on={emailOn}
            detail={emailSteps !== undefined ? `${emailSteps} email${emailSteps === 1 ? "" : "s"} in the sequence` : "In this segment"}
            action={
              <button type="button" onClick={onOpenSequence} className="text-xs font-medium text-primary hover:underline">
                View
              </button>
            }
          />
          <ChannelRow
            icon={<Linkedin className="h-4 w-4" />}
            name="LinkedIn"
            on={linkedinOn}
            detail={linkedinOn ? `${liSteps || "Some"} LinkedIn step${liSteps === 1 ? "" : "s"}` : "Not used in this segment"}
          />
        </div>
      </Block>

      <Block
        icon={<Package />}
        title="What you offer"
        hint={
          fromProject
            ? `What ${seller?.company_name || websiteHost(campaign.source_website) || "this website"} sells, from its setup run. Quill writes as this company.`
            : "From your company profile; every segment uses it."
        }
        action={
          canEdit && !fromProject ? (
            <Link href={workspacePath(ws, "/settings/company-profile")} className="text-xs font-medium text-primary hover:underline">
              Edit
            </Link>
          ) : null
        }
      >
        <div className={cn(card, "px-4 py-3 text-sm text-gray-800 dark:text-foreground")}>
          {offering || <span className="text-muted-foreground">{seller || profile ? "Not set yet." : "Loading…"}</span>}
        </div>
      </Block>

      <Block icon={<AlertCircle />} title="Customer problem" action={editTargeting}>
        <div className={cn(card, "px-4 py-3 text-sm text-gray-800 dark:text-foreground")}>
          {pains.length ? (
            <ul className="list-disc space-y-1 pl-4">
              {pains.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : (
            <span className="text-muted-foreground">{icp ? "Not set yet." : "Loading…"}</span>
          )}
          {icp?.persona?.angle ? (
            <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-muted-foreground dark:border-border">
              <span className="font-medium text-gray-700 dark:text-foreground">Angle:</span> {icp.persona.angle}
            </p>
          ) : null}
        </div>
      </Block>

      <Block icon={<Crosshair />} title="Targeting" hint={icp?.description || undefined} action={editTargeting}>
        <div className={cn(card, "space-y-3 px-4 py-3")}>
          {!icp ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            <>
              {locations.length ? (
                <div>
                  <p className={cn(label, "mb-1.5")}>Where</p>
                  <Chips items={locations} render={(s) => <Country name={s} />} />
                </div>
              ) : null}
              {f?.organization_num_employees_ranges?.length ? (
                <div>
                  <p className={cn(label, "mb-1.5")}>Company size</p>
                  <Chips items={f.organization_num_employees_ranges} render={sizeRange} />
                </div>
              ) : null}
              {f?.person_titles?.length ? (
                <div>
                  <p className={cn(label, "mb-1.5")}>Job titles</p>
                  <Chips items={f.person_titles} />
                </div>
              ) : null}
              {f?.organization_industries?.length || f?.q_organization_keyword_tags?.length ? (
                <div>
                  <p className={cn(label, "mb-1.5")}>Industries and keywords</p>
                  <Chips items={[...(f?.organization_industries ?? []), ...(f?.q_organization_keyword_tags ?? [])]} />
                </div>
              ) : null}
              {f?.site_checks?.length ? (
                <div>
                  <p className={cn(label, "mb-1.5")}>Website checks</p>
                  <Chips items={f.site_checks} />
                </div>
              ) : null}
              {!locations.length && !f?.organization_num_employees_ranges?.length && !f?.person_titles?.length ? (
                <p className="text-sm text-muted-foreground">No filters: anyone the search returns.</p>
              ) : null}
            </>
          )}
        </div>
      </Block>

      <Block
        icon={<CalendarDays />}
        title="Booking link"
        hint="Used when a reply asks for a call. Shared by all segments."
        action={
          canEdit ? (
            <Link href={workspacePath(ws, "/settings/agent")} className="text-xs font-medium text-primary hover:underline">
              Edit in Auto-replies
            </Link>
          ) : null
        }
      >
        <div className={cn(card, "truncate px-4 py-3 text-sm text-gray-800 dark:text-foreground")}>
          {profile?.booking_url ? (
            <a href={profile.booking_url} target="_blank" rel="noopener noreferrer" className="hover:underline">
              {profile.booking_url}
            </a>
          ) : (
            <span className="text-muted-foreground">No booking link yet.</span>
          )}
        </div>
      </Block>

      <Block
        icon={<Settings2 />}
        title="How Atlas runs it"
        action={
          editingBudget || !canEdit ? null : (
            <button
              type="button"
              onClick={() => {
                setBudget({ ...EMPTY_BUDGET, ...(campaign.budget ?? {}) });
                setEditingBudget(true);
              }}
              className="text-xs font-medium text-primary hover:underline"
            >
              Edit budget
            </button>
          )
        }
      >
        <div className={cn(card, "p-4")}>
          {editingBudget ? (
            <>
              <BudgetFields value={budget} onChange={setBudget} />
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditingBudget(false)}>
                  Cancel
                </Button>
                <Button size="sm" disabled={saving} onClick={() => void saveBudget()}>
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
            </>
          ) : (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
              <div>
                <dt className={label}>Mode</dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-foreground">{MODE_LABEL[campaign.mode] ?? campaign.mode}</dd>
              </div>
              <div>
                <dt className={label}>Mailboxes</dt>
                <dd className="mt-1 font-medium tabular-nums text-gray-900 dark:text-foreground">{campaign.mailbox_ids?.length ?? 0}</dd>
              </div>
              <div className="col-span-2">
                <dt className={label}>Budget</dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-foreground">{describeBudget(campaign.budget)}</dd>
              </div>
              <div>
                <dt className={label}>Website</dt>
                <dd className="mt-1 truncate font-medium text-gray-900 dark:text-foreground">{websiteHost(campaign.source_website) || "None"}</dd>
              </div>
              <div>
                <dt className={label}>Created</dt>
                <dd className="mt-1 font-medium text-gray-900 dark:text-foreground" title={new Date(campaign.created_at).toLocaleString()}>
                  {campaign.auto_created ? (
                    <span className="inline-flex items-center gap-1.5">
                      <AgentAvatar id="atlas" size="xs" />
                      {new Date(campaign.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} by Atlas
                    </span>
                  ) : (
                    new Date(campaign.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
                  )}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </Block>

      <Block icon={<Gauge />} title="Forecast" hint="From your balance and sending capacity.">
        <div className={cn(card, "p-4")}>
          {estimate ? (
            <dl className="space-y-2.5 text-sm">
              {[
                ["Cost per prospect", `${formatCredits(estimate.cost_per_lead)} credits`],
                ["Credits available", formatCredits(estimate.credits_available)],
                ["Prospects you can reach", `~${estimate.estimated_leads.toLocaleString()}`],
                ["Daily sending capacity", `${estimate.daily_capacity.toLocaleString()}/day`],
                ["Credits spent", formatCredits(campaign.stats?.credits_spent ?? 0)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="font-semibold tabular-nums text-gray-900 dark:text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-xs text-muted-foreground">Forecast unavailable.</p>
          )}
        </div>
      </Block>

      {icp && canEdit ? (
        <Block icon={<Users />} title="Include and leave out" hint="Changes apply from the next batch Scout works.">
          <AudienceRulesCard workspaceId={ws} icp={icp} currentSite={websiteHost(campaign.source_website)} />
        </Block>
      ) : icp && (icp.includes?.projects?.length || icp.exclusions?.countries?.length || icp.exclusions?.projects?.length) ? (
        <Block icon={<Users />} title="Include and leave out">
          <div className={cn(card, "space-y-2 px-4 py-3 text-xs")}>
            {icp.includes?.projects?.length ? <p><span className="text-muted-foreground">Includes: </span>{icp.includes.projects.join(", ")}</p> : null}
            {icp.exclusions?.countries?.length || icp.exclusions?.projects?.length ? (
              <p><span className="text-muted-foreground">Leaves out: </span>{[...(icp.exclusions.countries ?? []), ...(icp.exclusions.projects ?? [])].join(", ")}</p>
            ) : null}
          </div>
        </Block>
      ) : null}

      {icp?.exclusions?.domains?.length || icp?.exclusions?.company_names?.length ? (
        <Block icon={<Building2 />} title="Left out">
          <div className={cn(card, "px-4 py-3")}>
            <Chips items={[...(icp.exclusions.company_names ?? []), ...(icp.exclusions.domains ?? [])]} />
          </div>
        </Block>
      ) : null}
    </div>
  );
}
