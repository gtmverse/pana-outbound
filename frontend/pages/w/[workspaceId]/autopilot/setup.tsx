import { useEffect, useMemo, useState, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ArrowLeft, Check, Loader2, Sparkles, Users } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { EventCampaignSetup } from "@/components/outbound/event-campaign-setup";
import { CampaignStartHero, type StartMode } from "@/components/outbound/campaign-start-hero";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  BudgetFields,
  IcpEditor,
  ListInput,
  Panel,
} from "@/components/outbound/outbound-ui";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import {
  EMPTY_BUDGET,
  EMPTY_ICP_DRAFT,
  errorMessage,
  listResults,
  normalizeIcpDraft,
  outbound,
  type CampaignBudget,
  type CampaignMode,
  type CompanyProfile,
  type Icp,
  type IcpDraft,
  type IcpPreview,
} from "@/lib/outbound";

type Step = "website" | "profile" | "icp" | "launch";

const STEPS: { id: Step; label: string }[] = [
  { id: "website", label: "Website" },
  { id: "profile", label: "Company profile" },
  { id: "icp", label: "Ideal customer" },
  { id: "launch", label: "Mailboxes & budget" },
];

type IcpMode = "suggested" | "describe" | "manual";

function Stepper({
  current,
  skipped,
  onSelect,
}: {
  current: Step;
  skipped: ReadonlySet<Step>;
  onSelect: (step: Step) => void;
}) {
  const idx = STEPS.findIndex((s) => s.id === current);
  return (
    <ol className="flex flex-wrap items-center gap-2 text-xs">
      {STEPS.map((s, i) => {
        const done = i < idx;
        const isSkipped = done && skipped.has(s.id);
        const content = (
          <>
            <span
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold",
                done && !isSkipped && "border-primary bg-primary text-primary-foreground",
                isSkipped && "border-amber-400 bg-amber-50 text-amber-600 dark:bg-amber-950/40",
                i === idx && "border-primary text-primary",
                i > idx && "border-gray-200 text-gray-400",
              )}
            >
              {isSkipped ? "!" : done ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className={cn("font-medium", i === idx ? "text-gray-900 dark:text-foreground" : "text-gray-500")}>
              {s.label}
            </span>
          </>
        );
        return (
          <li key={s.id} className="flex items-center gap-2">
            {done ? (
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                title={isSkipped ? `${s.label}: skipped` : `Back to ${s.label}`}
                aria-label={isSkipped ? `${s.label}, skipped. Go back to this step` : `Go back to ${s.label}`}
                className="group flex items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 [&>span:last-child]:group-hover:text-gray-900 dark:[&>span:last-child]:group-hover:text-foreground"
              >
                {content}
              </button>
            ) : (
              <span className="flex items-center gap-2" aria-current={i === idx ? "step" : undefined}>
                {content}
              </span>
            )}
            {i < STEPS.length - 1 ? <span className="mx-1 h-px w-6 bg-gray-200" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

function AutopilotSetupPage() {
  const access = useAccess();
  const workspaceId = useWorkspaceId();
  if (access.loaded && !access.can("segments", "create")) {
    return (
      <div className="mx-auto max-w-md px-6 py-20 text-center">
        <h1 className="text-lg font-semibold text-gray-900 dark:text-foreground">You have view-only access</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Ask an admin or member to start a new segment.</p>
        <Button asChild variant="outline" className="mt-5">
          <Link href={workspaceId ? workspacePath(workspaceId, "/autopilot") : "/"}>Back to segments</Link>
        </Button>
      </div>
    );
  }
  return <SetupStart canEditCompany={access.can("agent", "edit")} />;
}

/** Website flow by default; the event flow when opened from the home screen's "Around an event". */
function SetupStart({ canEditCompany }: { canEditCompany: boolean }) {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  // The event flow, opened from the hero's "Around an event" or a ?source=event link.
  const [event, setEvent] = useState<{ id?: string; url?: string; groups?: string[] } | null>(null);
  const [checkedQuery, setCheckedQuery] = useState(false);

  useEffect(() => {
    if (!router.isReady || checkedQuery) return;
    const q = router.query;
    if (typeof q.event === "string" || q.source === "event") {
      setEvent({
        id: typeof q.event === "string" ? q.event : undefined,
        url: typeof q.url === "string" ? q.url : undefined,
        groups: typeof q.groups === "string" ? q.groups.split(",").filter(Boolean) : undefined,
      });
    }
    setCheckedQuery(true);
  }, [router.isReady, router.query, checkedQuery]);

  if (!checkedQuery) return null;
  if (event && workspaceId) {
    return (
      <EventCampaignSetup
        key={`${event.id ?? ""}|${event.url ?? ""}`}
        workspaceId={workspaceId}
        initialJobId={event.id}
        initialUrl={event.url}
        initialGroups={event.groups}
        onBack={() => {
          setEvent(null);
          if (router.query.source || router.query.event) {
            void router.replace(workspacePath(workspaceId, "/autopilot/setup"), undefined, { shallow: true });
          }
        }}
      />
    );
  }
  return <SetupFlow canEditCompany={canEditCompany} onStartEvent={(url) => setEvent({ url: url || undefined })}
    />;
}

function SetupFlow({
  canEditCompany,
  onStartEvent,
}: {
  canEditCompany: boolean;
  /** "Around an event": hands the event page ("" to search by name) to the event flow. */
  onStartEvent: (url: string) => void;
}) {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const [step, setStep] = useState<Step>("website");
  const [startMode, setStartMode] = useState<StartMode>("website");
  const [eventUrl, setEventUrl] = useState("");
  // Steps passed with "Skip"; the stepper marks them "!" instead of a tick.
  const [skipped, setSkipped] = useState<ReadonlySet<Step>>(() => new Set());
  const clearSkipped = () => setSkipped(new Set());

  // --- website / profile
  const { data: savedProfile, mutate: mutateProfile } = useSWR(
    workspaceId ? ["outbound-company-profile", workspaceId] : null,
    () => outbound.getCompanyProfile(workspaceId as string),
    { shouldRetryOnError: false },
  );
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [profile, setProfile] = useState<CompanyProfile | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Members can't edit the company profile, so they start from the saved one.
  useEffect(() => {
    if (!canEditCompany && savedProfile?.status === "ready" && step === "website") setStep("icp");
  }, [canEditCompany, savedProfile, step]);

  useEffect(() => {
    if (!savedProfile) return;
    if (!websiteUrl && savedProfile.website_url) setWebsiteUrl(savedProfile.website_url);
    if (savedProfile.status === "ready" && !profile) setProfile(savedProfile);
    if (savedProfile.status === "analyzing") setAnalyzing(true);
  }, [savedProfile, websiteUrl, profile]);

  // Poll while the website is being analysed.
  useEffect(() => {
    if (!analyzing || !workspaceId) return;
    const t = setInterval(async () => {
      try {
        const p = await outbound.getCompanyProfile(workspaceId);
        if (p.status === "ready") {
          setAnalyzing(false);
          setProfile(p);
          void mutateProfile(p, false);
          void mutateIcps();
          clearSkipped();
          setStep("profile");
        } else if (p.status === "failed") {
          setAnalyzing(false);
          toast.error(p.error || "We couldn't analyse that website. Check the URL or describe your ICP instead.");
        }
      } catch {
        /* keep polling */
      }
    }, 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analyzing, workspaceId]);

  const startAnalyze = async () => {
    if (!workspaceId) return;
    if (!canEditCompany) {
      toast.error("Only an admin can set up the company profile. Ask an admin to add your website first.");
      return;
    }
    const url = websiteUrl.trim();
    if (!url) {
      toast.error("Enter your website");
      return;
    }
    try {
      setAnalyzing(true);
      await outbound.analyzeWebsite(workspaceId, url);
    } catch (err) {
      setAnalyzing(false);
      toast.error(errorMessage(err, "Could not start the website analysis"));
    }
  };

  const saveProfileAndContinue = async () => {
    if (!workspaceId || !profile) return;
    if (!canEditCompany) {
      setStep("icp");
      return;
    }
    setSavingProfile(true);
    try {
      const saved = await outbound.saveCompanyProfile(workspaceId, profile);
      setProfile(saved);
      void mutateProfile(saved, false);
      clearSkipped();
      setStep("icp");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the company profile"));
    } finally {
      setSavingProfile(false);
    }
  };

  // --- ICPs
  const { data: icpData, mutate: mutateIcps } = useSWR(
    workspaceId ? ["outbound-icps", workspaceId] : null,
    () => outbound.listIcps(workspaceId as string),
  );
  const icps = useMemo(() => listResults<Icp>(icpData).map(normalizeIcpDraft), [icpData]);
  const suggested = icps.filter((i) => i.source === "website_ai");
  const [icpMode, setIcpMode] = useState<IcpMode>("suggested");
  const [selectedIcpId, setSelectedIcpId] = useState<string | null>(null);
  const [describeText, setDescribeText] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [draft, setDraft] = useState<IcpDraft>(EMPTY_ICP_DRAFT);
  const [savingIcp, setSavingIcp] = useState(false);
  const [preview, setPreview] = useState<IcpPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    if (icps.length && !selectedIcpId) {
      setSelectedIcpId((suggested[0] ?? icps[0]).id);
    }
    if (!suggested.length && icpMode === "suggested" && icpData) setIcpMode("describe");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [icpData]);

  const draftFromText = async () => {
    if (!workspaceId || !describeText.trim()) return;
    setDrafting(true);
    try {
      const d = await outbound.icpFromText(workspaceId, describeText.trim());
      setDraft(normalizeIcpDraft(d));
      setIcpMode("manual");
    } catch (err) {
      toast.error(errorMessage(err, "Could not turn that into an ICP"));
    } finally {
      setDrafting(false);
    }
  };

  const runPreview = async (icpId: string) => {
    if (!workspaceId) return;
    setPreviewing(true);
    setPreview(null);
    try {
      setPreview(await outbound.previewIcp(workspaceId, icpId));
    } catch (err) {
      toast.error(errorMessage(err, "Could not preview matching prospects"));
    } finally {
      setPreviewing(false);
    }
  };

  /** Saves the manual draft if needed; returns the ICP id to use. */
  const ensureIcp = async (): Promise<string | null> => {
    if (!workspaceId) return null;
    if (icpMode !== "manual") return selectedIcpId;
    if (!draft.name.trim()) {
      toast.error("Give the ICP a name");
      return null;
    }
    setSavingIcp(true);
    try {
      const created = await outbound.createIcp(workspaceId, { ...draft, source: "user" });
      await mutateIcps();
      setSelectedIcpId(created.id);
      setIcpMode("suggested");
      return created.id;
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the ICP"));
      return null;
    } finally {
      setSavingIcp(false);
    }
  };

  const previewCurrent = async () => {
    const id = await ensureIcp();
    if (id) await runPreview(id);
  };

  const continueFromIcp = async () => {
    const id = await ensureIcp();
    if (id) setStep("launch");
  };

  // --- launch
  const { data: mailboxes = [], isLoading: mailboxesLoading } = useSWR(
    workspaceId && step === "launch" ? ["outbound-mailboxes", workspaceId] : null,
    () => outbound.listMailboxes(workspaceId as string),
  );
  const usableMailboxes = mailboxes.filter((m) => m.status === "connected");
  const [mailboxIds, setMailboxIds] = useState<string[]>([]);
  const [mode, setMode] = useState<CampaignMode>("review_first");
  const [budget, setBudget] = useState<CampaignBudget>(EMPTY_BUDGET);
  const [campaignName, setCampaignName] = useState("");
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    if (usableMailboxes.length && !mailboxIds.length) {
      setMailboxIds(usableMailboxes.map((m) => m.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mailboxes]);

  const selectedIcp = icps.find((i) => i.id === selectedIcpId) ?? null;

  const createAndLaunch = async (launch: boolean) => {
    if (!workspaceId || !selectedIcpId) return;
    if (!mailboxIds.length) {
      toast.error("Pick at least one mailbox to send from");
      return;
    }
    setLaunching(true);
    try {
      const campaign = await outbound.autoCreateCampaign(workspaceId, {
        icp_id: selectedIcpId,
        mailbox_ids: mailboxIds,
        mode,
        budget,
        ...(campaignName.trim() ? { name: campaignName.trim() } : {}),
      });
      if (launch) {
        await outbound.launchCampaign(workspaceId, campaign.id);
        toast.success("Campaign launched");
      } else {
        toast.success("Campaign saved as draft");
      }
      void router.push(workspacePath(workspaceId, `/autopilot/${campaign.id}`));
    } catch (err) {
      toast.error(errorMessage(err, "Could not create the campaign"));
    } finally {
      setLaunching(false);
    }
  };

  const skipToIcp = () => {
    setProfile(
      savedProfile ?? {
        website_url: websiteUrl,
        company_name: "",
        summary: "",
        offering: "",
        value_props: [],
        proof_points: [],
        target_customers: [],
        competitors: [],
        tone: "",
        status: "empty",
      },
    );
    setIcpMode("describe");
    if (savedProfile?.status !== "ready") setSkipped(new Set<Step>(["website", "profile"]));
    setStep("icp");
  };

  const setProfileField = <K extends keyof CompanyProfile>(k: K, v: CompanyProfile[K]) =>
    setProfile((p) => (p ? { ...p, [k]: v } : p));

  return (
    <div className="min-h-full bg-gray-50 dark:bg-background">
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-gray-200 bg-white px-6 dark:border-border dark:bg-card">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="h-8 w-8" asChild>
            <Link href={workspacePath(workspaceId, "/autopilot")} aria-label="Back to campaigns">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-sm font-semibold text-gray-900 dark:text-foreground">Set up an autopilot campaign</h1>
        </div>
        <Stepper current={step} skipped={skipped} onSelect={(s) => setStep(s === "profile" && !profile ? "website" : s)} />
      </div>

      <div className={cn("mx-auto space-y-5 px-6 py-8", step === "website" ? "max-w-5xl" : "max-w-3xl")}>
        {step === "website" ? (
          <>
            <CampaignStartHero
              mode={startMode}
              onModeChange={setStartMode}
              value={startMode === "event" ? eventUrl : websiteUrl}
              onChange={startMode === "event" ? setEventUrl : setWebsiteUrl}
              onSubmit={() => (startMode === "event" ? onStartEvent(eventUrl.trim()) : void startAnalyze())}
              busy={startMode === "website" && analyzing}
              busyLabel="Reading your site…"
              links={
                startMode === "event" ? (
                  <>
                    <button type="button" onClick={() => onStartEvent("")}>
                      Search events by name
                    </button>
                    <Link href={workspacePath(workspaceId, "/leads?import=1")}>Upload an attendee list (CSV)</Link>
                  </>
                ) : (
                  <>
                    {savedProfile?.status === "ready" ? (
                      <button
                        type="button"
                        onClick={() => {
                          clearSkipped();
                          setStep("profile");
                        }}
                      >
                        Use saved profile
                      </button>
                    ) : null}
                    <button type="button" onClick={skipToIcp}>
                      Skip, I&apos;ll describe my ICP myself
                    </button>
                  </>
                )
              }
            />
            {startMode === "website" && analyzing ? (
              <p className="text-center text-xs text-gray-500">
                Reading your pages. This usually takes under a minute; you can leave this page open.
              </p>
            ) : null}
          </>
        ) : null}

        {step === "profile" && profile ? (
          <Panel
            title="Company profile"
            description="Check what we learned. Autopilot uses this to write your emails."
          >
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cp-name">Company name</Label>
                  <Input id="cp-name" value={profile.company_name} onChange={(e) => setProfileField("company_name", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-tone">Tone of voice</Label>
                  <Input id="cp-tone" value={profile.tone} placeholder="Friendly, direct" onChange={(e) => setProfileField("tone", e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-summary">Summary</Label>
                <Textarea id="cp-summary" rows={3} value={profile.summary} onChange={(e) => setProfileField("summary", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-offering">What you sell</Label>
                <Textarea id="cp-offering" rows={2} value={profile.offering} onChange={(e) => setProfileField("offering", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-vp">Value propositions</Label>
                <ListInput id="cp-vp" value={profile.value_props ?? []} onChange={(v) => setProfileField("value_props", v)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-proof">Proof points (customers, results)</Label>
                <ListInput id="cp-proof" value={profile.proof_points ?? []} onChange={(v) => setProfileField("proof_points", v)} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cp-targets">Typical customers</Label>
                  <ListInput id="cp-targets" value={profile.target_customers ?? []} onChange={(v) => setProfileField("target_customers", v)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-comp">Competitors</Label>
                  <ListInput id="cp-comp" value={profile.competitors ?? []} onChange={(v) => setProfileField("competitors", v)} />
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-between">
              <Button variant="outline" onClick={() => setStep("website")}>Back</Button>
              <Button onClick={() => void saveProfileAndContinue()} disabled={savingProfile}>
                {savingProfile ? "Saving…" : "Continue"}
              </Button>
            </div>
          </Panel>
        ) : null}

        {step === "icp" ? (
          <>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["suggested", `Suggested${suggested.length ? ` (${suggested.length})` : ""}`],
                  ["describe", "Describe in words"],
                  ["manual", "Build manually"],
                ] as [IcpMode, string][]
              ).map(([m, label]) => (
                <Button
                  key={m}
                  size="sm"
                  variant={icpMode === m ? "default" : "outline"}
                  onClick={() => setIcpMode(m)}
                >
                  {label}
                </Button>
              ))}
            </div>

            {icpMode === "suggested" ? (
              <Panel title="Choose who to target" description="Profiles suggested from your website, plus any you saved before.">
                {!icps.length ? (
                  <p className="text-sm text-gray-500">
                    No ICPs yet. Describe your ideal customer in words or build one manually.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {icps.map((icp) => (
                      <button
                        key={icp.id}
                        type="button"
                        onClick={() => {
                          setSelectedIcpId(icp.id);
                          setPreview(null);
                        }}
                        className={cn(
                          "w-full rounded-xl border p-4 text-left transition-colors",
                          selectedIcpId === icp.id
                            ? "border-primary bg-primary/5 ring-1 ring-primary"
                            : "border-gray-200 hover:bg-gray-50 dark:border-border",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-gray-900 dark:text-foreground">{icp.name}</span>
                          {icp.source === "website_ai" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700">
                              <Sparkles className="h-3 w-3" /> AI suggested
                            </span>
                          ) : null}
                        </div>
                        {icp.description ? <p className="mt-1 text-xs text-gray-500">{icp.description}</p> : null}
                        <p className="mt-2 text-xs text-gray-600">
                          {[
                            icp.filters.person_titles.slice(0, 3).join(", "),
                            icp.filters.organization_industries.slice(0, 2).join(", "),
                            icp.filters.organization_locations.slice(0, 2).join(", "),
                          ]
                            .filter(Boolean)
                            .join(" · ") || "No filters yet"}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </Panel>
            ) : null}

            {icpMode === "describe" ? (
              <Panel
                title="Describe your ideal customer"
                description="Plain words are fine. We turn it into search filters you can review."
              >
                <Textarea
                  aria-label="Describe your ideal customer"
                  rows={4}
                  value={describeText}
                  onChange={(e) => setDescribeText(e.target.value)}
                  placeholder="Heads of Sales and RevOps at 50–500 person B2B SaaS companies in the US and UK that use HubSpot"
                />
                <div className="mt-3 flex justify-end">
                  <Button onClick={() => void draftFromText()} disabled={drafting || !describeText.trim()} className="gap-2">
                    {drafting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {drafting ? "Building…" : "Build ICP"}
                  </Button>
                </div>
              </Panel>
            ) : null}

            {icpMode === "manual" ? (
              <Panel title="ICP filters" description="These map directly to the prospect search.">
                <IcpEditor value={draft} onChange={setDraft} idPrefix="setup-icp" />
              </Panel>
            ) : null}

            {icpMode !== "describe" ? (
              <Panel
                title="Matching prospects"
                description="Previewing is free and doesn't use credits."
                actions={
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={previewing || savingIcp || (icpMode === "suggested" && !selectedIcpId)}
                    onClick={() => void previewCurrent()}
                  >
                    {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Users className="h-3.5 w-3.5" />}
                    Preview
                  </Button>
                }
              >
                {preview ? (
                  <div>
                    <p className="text-sm text-gray-900 dark:text-foreground">
                      About <span className="font-semibold">{preview.total.toLocaleString()}</span> people match.
                    </p>
                    {preview.sample.length ? (
                      <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-100 text-xs dark:divide-border dark:border-border">
                        {preview.sample.slice(0, 8).map((p, i) => (
                          <li key={i} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                            <span className="font-medium text-gray-800 dark:text-foreground">
                              {[p.first_name, p.last_name].filter(Boolean).join(" ")}
                            </span>
                            <span className="text-gray-500">
                              {[p.title, p.company, p.location].filter(Boolean).join(" · ")}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    {icpMode === "manual"
                      ? "Preview saves this ICP and counts the people who match."
                      : "Check how many people match before you launch."}
                  </p>
                )}
              </Panel>
            ) : null}

            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep(profile ? "profile" : "website")}>Back</Button>
              <Button
                onClick={() => void continueFromIcp()}
                disabled={savingIcp || icpMode === "describe" || (icpMode === "suggested" && !selectedIcpId)}
              >
                {savingIcp ? "Saving…" : "Continue"}
              </Button>
            </div>
          </>
        ) : null}

        {step === "launch" ? (
          <>
            <Panel
              title="Send from"
              description="Autopilot spreads sends across these mailboxes and respects each one's daily limit."
            >
              {mailboxesLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
              ) : !usableMailboxes.length ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  No connected mailbox yet.{" "}
                  <Link className="font-semibold underline" href={workspacePath(workspaceId, "/settings/integrations")}>
                    Connect Gmail, Outlook or SMTP
                  </Link>{" "}
                  and come back.
                </div>
              ) : (
                <div className="space-y-2">
                  {usableMailboxes.map((m) => {
                    const on = mailboxIds.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className={cn(
                          "flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-sm",
                          on ? "border-primary bg-primary/5" : "border-gray-200 dark:border-border",
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() =>
                              setMailboxIds((ids) => (on ? ids.filter((x) => x !== m.id) : [...ids, m.id]))
                            }
                          />
                          {m.email_address}
                        </span>
                        <span className="text-xs capitalize text-gray-500">{m.provider}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </Panel>

            <Panel title="How should it run?">
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["review_first", "Review first", "You approve the first batch of emails, then it runs on its own."],
                    ["autopilot", "Full autopilot", "Finds, writes and sends without waiting for approval."],
                  ] as [CampaignMode, string, string][]
                ).map(([m, title, desc]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={cn(
                      "rounded-xl border p-4 text-left",
                      mode === m ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-gray-200 dark:border-border",
                    )}
                  >
                    <p className="text-sm font-semibold text-gray-900 dark:text-foreground">{title}</p>
                    <p className="mt-1 text-xs text-gray-500">{desc}</p>
                  </button>
                ))}
              </div>
            </Panel>

            <Panel
              title="Budget & limits"
              description="Leave everything blank to keep running while your workspace has credits."
            >
              <BudgetFields value={budget} onChange={setBudget} />
              <div className="mt-4 space-y-1.5">
                <Label htmlFor="campaign-name">Campaign name (optional)</Label>
                <Input
                  id="campaign-name"
                  value={campaignName}
                  placeholder={selectedIcp ? `${selectedIcp.name} outbound` : "Autopilot campaign"}
                  onChange={(e) => setCampaignName(e.target.value)}
                />
              </div>
            </Panel>

            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="outline" onClick={() => setStep("icp")}>Back</Button>
              <div className="flex gap-2">
                <Button variant="outline" disabled={launching || !mailboxIds.length} onClick={() => void createAndLaunch(false)}>
                  Save as draft
                </Button>
                <Button disabled={launching || !mailboxIds.length} onClick={() => void createAndLaunch(true)} className="gap-2">
                  {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Create &amp; launch
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

AutopilotSetupPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default AutopilotSetupPage;
