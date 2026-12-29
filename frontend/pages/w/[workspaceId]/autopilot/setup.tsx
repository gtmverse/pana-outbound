import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR, { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import { ArrowLeft, ArrowRight, Loader2, Sparkles, Users } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { EventCampaignSetup } from "@/components/outbound/event-campaign-setup";
import { CampaignStartHero, type StartMode, type StartSubmit } from "@/components/outbound/campaign-start-hero";
import { ProspectSearch } from "@/components/outbound/prospect-search";
import { LaunchPlan } from "@/components/outbound/launch-plan";
import { ProfileReview } from "@/components/outbound/profile-review";
import { SellerPicker, type SellerOption } from "@/components/outbound/seller-picker";
import { MANUAL_GROUP_KEY, groupSegmentsByWebsite, websiteHost } from "@/lib/segmentGroups";
import { groupRun } from "@/lib/segmentRun";
import { lastRunSite, runningProjects, runningSite } from "@/lib/homeProject";
import { IcpReview, type IcpMode } from "@/components/outbound/icp-review";
import { LIME_BTN, SETUP_STEPS, SetupFooter, SetupStepper, type SetupStepId } from "@/components/outbound/setup-ui";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CharCount } from "@/components/ui/char-count";
import {
  IcpEditor,
  Panel,
} from "@/components/outbound/outbound-ui";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { readSetupDraft, writeSetupDraft } from "@/lib/setupDraft";
import {
  EMPTY_BUDGET,
  ICP_TEXT_LIMIT,
  EMPTY_ICP_DRAFT,
  errorMessage,
  listResults,
  normalizeIcpDraft,
  outbound,
  type AutostartJob,
  type Campaign,
  type CompanyProfile,
  type Icp,
  type IcpDraft,
  type IcpPreview,
} from "@/lib/outbound";

type Step = SetupStepId;

const START_MODE_KEY = "outbound_start_mode";

/** The last Autopilot / Review steps choice; Autopilot when none. */
function storedMode(): StartMode {
  try {
    return localStorage.getItem(START_MODE_KEY) === "review" ? "review" : "autopilot";
  } catch {
    return "autopilot";
  }
}

function blankProfile(websiteUrl: string): CompanyProfile {
  return {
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
  } as CompanyProfile;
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
  // One box for everything: people to find, a company website, or an event page.
  const [startText, setStartText] = useState("");
  // The people search being shown (from the start box).
  const [searchQuery, setSearchQuery] = useState<string | null>(null);
  // The segment came from a search, so "Back" on the last step returns to it.
  const [fromSearch, setFromSearch] = useState(false);
  // Steps passed with "Skip"; the stepper marks them "!" instead of a tick.
  const [skipped, setSkipped] = useState<ReadonlySet<Step>>(() => new Set());
  const clearSkipped = () => setSkipped(new Set());
  // Autopilot (default): the team runs it through. Review: one step at a time.
  const [mode, setModeState] = useState<StartMode>("autopilot");
  useEffect(() => setModeState(storedMode()), []);
  const setMode = (next: StartMode) => {
    setModeState(next);
    try {
      localStorage.setItem(START_MODE_KEY, next);
    } catch {
      /* storage unavailable */
    }
  };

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

  // --- who a search's emails are from (one of your websites)
  const [seller, setSeller] = useState<string | null>(null);
  const [sellerJob, setSellerJob] = useState<AutostartJob | null>(null);
  const [sellerLoading, setSellerLoading] = useState(false);
  const { data: campaignList } = useSWR(workspaceId ? ["outbound-campaigns", workspaceId] : null, () => outbound.listCampaigns(workspaceId as string));
  const sellerOptions = useMemo<SellerOption[]>(() => {
    const groups = groupSegmentsByWebsite(listResults<Campaign>(campaignList).filter((c) => c.status !== "stopped")).filter((g) => g.key !== MANUAL_GROUP_KEY);
    const out: SellerOption[] = groups.map((g) => ({ key: g.key, label: g.label, segments: g.segments.length, running: groupRun(g.segments).working.length > 0 }));
    const own = websiteHost(savedProfile?.website_url);
    if (own && !out.some((o) => o.key === own)) out.unshift({ key: own, label: own, segments: 0, running: false });
    return out;
  }, [campaignList, savedProfile?.website_url]);
  /** Load what Atlas knows about this website's company into the profile step. */
  const pickSeller = async (site: string) => {
    if (!workspaceId) return;
    setSeller(site);
    setSellerLoading(true);
    try {
      const job = await outbound.getAutostart(workspaceId, { site });
      setSellerJob(job);
      const c = job?.company;
      if (c && (c.offering || c.summary)) {
        const url = job.website_url || `https://${site}`;
        setProfile({ ...blankProfile(url), ...(c as Partial<CompanyProfile>), website_url: url, status: "ready" } as CompanyProfile);
      } else if (savedProfile && websiteHost(savedProfile.website_url) === site) {
        setProfile(savedProfile);
      } else {
        setProfile(blankProfile(`https://${site}`));
      }
    } catch {
      setSellerJob(null);
      setProfile(savedProfile && websiteHost(savedProfile.website_url) === site ? savedProfile : blankProfile(`https://${site}`));
    } finally {
      setSellerLoading(false);
    }
  };

  useEffect(() => {
    if (!savedProfile) return;
    if (!websiteUrl && savedProfile.website_url) setWebsiteUrl(savedProfile.website_url);
    if (savedProfile.status === "ready" && !profile) setProfile(savedProfile);
  }, [savedProfile, websiteUrl, profile]);

  // Review mode: poll while the website is read, then open the profile step.
  useEffect(() => {
    if (!analyzing || mode !== "review" || !workspaceId) return;
    const t = setInterval(async () => {
      try {
        const p = await outbound.getCompanyProfile(workspaceId);
        if (p.status === "ready") {
          setAnalyzing(false);
          setProfile(p);
          setSeller(websiteHost(p.website_url) || null);
          setSellerJob(null);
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
  }, [analyzing, mode, workspaceId]);

  /**
   * Autopilot: the same pipeline as the home screen (read the site, find the
   * segments, source people, write emails) with no review steps; the segments
   * land in the sidebar under that site and home shows the live progress.
   * Review: read the site, then the profile, ideal customer and launch steps.
   */
  const startAnalyze = async (typed?: string, startMode: StartMode = mode) => {
    if (!workspaceId) return;
    if (!canEditCompany) {
      toast.error("Only an admin can set up the company profile. Ask an admin to add your website first.");
      return;
    }
    const url = (typed ?? websiteUrl).trim();
    setWebsiteUrl(url);
    if (!url) {
      toast.error("Enter your website");
      return;
    }
    if (startMode === "review") {
      try {
        setAnalyzing(true);
        await outbound.analyzeWebsite(workspaceId, url);
      } catch (err) {
        setAnalyzing(false);
        toast.error(errorMessage(err, "Could not start the website analysis"));
      }
      return;
    }
    const home = workspacePath(workspaceId, "/home");
    setAnalyzing(true);
    try {
      const job = await outbound.startAutostart(workspaceId, { website_url: url });
      await globalMutate(["outbound-autostart", workspaceId], job, { revalidate: false });
      void mutateProfile();
      await router.push(home);
    } catch (err) {
      setAnalyzing(false);
      const e = err as { status?: number; response?: { status?: number } } | null;
      if (e?.status === 409 || e?.response?.status === 409) {
        toast.error("The team is still working on your last website. Follow it on Your team.");
        void router.push(home);
        return;
      }
      toast.error(errorMessage(err, "Could not start on that website"));
    }
  };

  // Opened from the Segments page's start box: ?q=<text>[&intent=website]
  // (runs it, the user already pressed go), or from a sidebar website's +:
  // ?site=<host> (fills it in; reading a site costs credits, so they press go).
  // Handled once per link, so a second link replaces the first.
  const handledQuery = useRef("");
  useEffect(() => {
    if (!router.isReady || !workspaceId) return;
    const q = typeof router.query.q === "string" ? router.query.q.trim() : "";
    const site = typeof router.query.site === "string" ? router.query.site.trim() : "";
    const icpId = typeof router.query.icp === "string" ? router.query.icp.trim() : "";
    const sig = `${router.query.intent ?? ""}|${q}|${site}|${icpId}`;
    if ((!q && !site && !icpId) || handledQuery.current === sig) return;
    handledQuery.current = sig;
    if (icpId) {
      // A website page's "same audience, more people": straight to the plan.
      setSelectedIcpId(icpId);
      setIcpMode("suggested");
      setFromSearch(false);
      clearSkipped();
      setStep("launch");
    } else if (site) {
      setStep("website");
      setSearchQuery(null);
      setStartText(site);
    } else {
      setStartText(q);
      if (router.query.intent === "website") void startAnalyze(q, storedMode());
      else setSearchQuery(q);
    }
    void router.replace(workspacePath(workspaceId, "/autopilot/setup"), undefined, { shallow: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, workspaceId, router.query.q, router.query.site, router.query.intent, router.query.icp]);

  const saveProfileAndContinue = async () => {
    if (!workspaceId || !profile) return;
    // From a search: the segment is for the company picked above.
    if (fromSearch && selectedIcpId) {
      if (!seller) {
        toast.error("Pick who these emails are from.");
        return;
      }
      setSavingProfile(true);
      try {
        if (canEditCompany) {
          if (sellerJob) await outbound.saveAutostartCompany(workspaceId, sellerJob.id, profile);
          else if (websiteHost(savedProfile?.website_url) === seller) void mutateProfile(await outbound.saveCompanyProfile(workspaceId, profile), false);
        }
        await outbound.updateIcp(workspaceId, selectedIcpId, { seller_website: `https://${seller}` });
        void mutateIcps();
        clearSkipped();
        setStep("icp");
      } catch (err) {
        toast.error(errorMessage(err, "Could not save the company"));
      } finally {
        setSavingProfile(false);
      }
      return;
    }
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

  // From a search: show who it finds straight away on the ideal-customer step.
  useEffect(() => {
    if (step === "icp" && fromSearch && selectedIcpId && icpMode === "suggested" && !preview && !previewing) void runPreview(selectedIcpId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, fromSearch, selectedIcpId]);

  const continueFromIcp = async () => {
    const id = await ensureIcp();
    if (id) {
      setFromSearch(false);
      setStep("launch");
    }
  };

  const onSearchSegment = async (icpId: string) => {
    if (mode === "autopilot" && workspaceId) {
      try {
        const campaign = await outbound.autostartSegment(workspaceId, icpId);
        void globalMutate(["outbound-campaigns", workspaceId]);
        toast.success(
          campaign.status === "active"
            ? "Segment started. The team is finding people now."
            : "Segment saved. It starts sending once a mailbox is connected.",
        );
        await router.push(workspacePath(workspaceId, `/autopilot/${campaign.id}`));
        return;
      } catch (err) {
        // The search is already saved as a segment: finish it by hand instead.
        toast.error(errorMessage(err, "Couldn’t start this segment. Pick mailboxes and budget instead."));
      }
    }
    // Review steps: the search becomes your ideal customer. Confirm the company
    // you sell for, check everyone it finds, then pick mailboxes and budget;
    // the segment is saved (once) from there and opens on its sequence.
    await mutateIcps();
    setSelectedIcpId(icpId);
    setIcpMode("suggested");
    setPreview(null);
    setFromSearch(true);
    clearSkipped();
    // Start on the company you're running now, else your profile's, else your first.
    const running = runningSite(runningProjects(listResults<Campaign>(campaignList)), workspaceId ? lastRunSite(workspaceId) : null);
    const first = running || websiteHost(savedProfile?.website_url) || sellerOptions[0]?.key || null;
    if (!profile) setProfile(savedProfile ?? blankProfile(websiteUrl));
    if (first) void pickSeller(first);
    setStep("profile");
    window.scrollTo({ top: 0 });
  };

  // --- launch
  const selectedIcp = icps.find((i) => i.id === selectedIcpId) ?? null;

  // Come back to the step the user left (e.g. after connecting a mailbox or
  // LinkedIn, or a reload), unless a link asked for something else.
  type FlowDraft = { step: Step; selectedIcpId: string | null; icpMode: IcpMode; fromSearch: boolean };
  const [flowRestored, setFlowRestored] = useState(false);
  useEffect(() => {
    if (!router.isReady || !workspaceId || flowRestored) return;
    const q = router.query;
    const linked = q.q || q.site || q.icp || q.intent;
    const saved = linked ? null : readSetupDraft<FlowDraft>(workspaceId, "flow");
    if (saved && (saved.step === "icp" || (saved.step === "launch" && saved.selectedIcpId))) {
      setSelectedIcpId(saved.selectedIcpId);
      setIcpMode(saved.icpMode || "suggested");
      setFromSearch(!!saved.fromSearch);
      setStep(saved.step);
    }
    setFlowRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, workspaceId]);
  useEffect(() => {
    if (!flowRestored || !workspaceId) return;
    if (step === "icp" || step === "launch") {
      writeSetupDraft(workspaceId, "flow", { step, selectedIcpId, icpMode, fromSearch } satisfies FlowDraft);
    } else {
      writeSetupDraft(workspaceId, "flow", null);
    }
  }, [flowRestored, workspaceId, step, selectedIcpId, icpMode, fromSearch]);

  const skipToIcp = () => {
    setProfile(savedProfile ?? blankProfile(websiteUrl));
    setIcpMode("describe");
    if (savedProfile?.status !== "ready") setSkipped(new Set<Step>(["website", "profile"]));
    setStep("icp");
  };

  const setProfileField = <K extends keyof CompanyProfile>(k: K, v: CompanyProfile[K]) =>
    setProfile((p) => (p ? { ...p, [k]: v } : p));

  // Autopilot has no review steps to show until one is opened by hand.
  const showStepper = mode === "review" || step !== "website";

  return (
    <div className="min-h-full bg-gray-50 dark:bg-background">
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-gray-200 bg-white px-6 dark:border-border dark:bg-card">
        <div className="flex min-w-0 items-center gap-4">
          <Link href={workspacePath(workspaceId, "/autopilot")} aria-label="Back to segments" className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-muted">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          {showStepper ? (
            <SetupStepper current={step} skipped={skipped} onSelect={(s) => setStep(s === "profile" && !profile ? "website" : s)} />
          ) : (
            <span className="text-[14px] font-semibold text-gray-900 dark:text-foreground">New segment</span>
          )}
        </div>
        {showStepper ? (
          <span className="hidden font-mono text-[11px] text-gray-400 md:inline">
            Step {SETUP_STEPS.findIndex((x) => x.id === step) + 1} of {SETUP_STEPS.length}
          </span>
        ) : null}
      </div>

      {step === "website" ? (
        <div className={cn("mx-auto space-y-5 px-6 py-8", searchQuery !== null ? "max-w-[1560px]" : "max-w-5xl")}>
        {step === "website" && searchQuery !== null && workspaceId ? (
          <ProspectSearch
            key={searchQuery}
            workspaceId={workspaceId}
            initialText={searchQuery}
            canCreate
            onBack={() => setSearchQuery(null)}
            onSegmentReady={onSearchSegment}
            createLabel={mode === "autopilot" ? "Start this segment" : "Turn into a segment"}
          />
        ) : null}
        {step === "website" && searchQuery === null ? (
          <>
            <CampaignStartHero
              value={startText}
              onChange={setStartText}
              onSubmit={(start: StartSubmit) => {
                if (start.intent === "event") onStartEvent(start.url);
                else if (start.intent === "website") void startAnalyze(start.url);
                else setSearchQuery(start.text);
              }}
              busy={analyzing}
              busyLabel={mode === "autopilot" ? "Starting the team…" : "Reading the site…"}
              mode={mode}
              onMode={setMode}
              links={
                <>
                  {savedProfile?.status === "ready" ? (
                    <button
                      type="button"
                      onClick={() => {
                        clearSkipped();
                        setStep("profile");
                      }}
                    >
                      Use my saved company profile
                    </button>
                  ) : null}
                  <button type="button" onClick={skipToIcp}>
                    Build filters by hand
                  </button>
                  <button type="button" onClick={() => onStartEvent("")}>
                    Search events by name
                  </button>
                  <Link href={workspacePath(workspaceId, "/leads?import=1")}>Upload a list (CSV)</Link>
                </>
              }
            />
            {analyzing ? (
              <p className="text-center text-xs text-gray-500">
                {mode === "autopilot"
                  ? "Handing this to the team. You'll see each step on Your team, and the new segments appear under this site."
                  : "Reading your pages. This usually takes under a minute; you can leave this page open."}
              </p>
            ) : null}
          </>
        ) : null}

        </div>
      ) : null}

      {step === "profile" && profile ? (
        <div className="flex min-h-[calc(100vh-7.5rem)] flex-col">
          <div className="mx-auto w-full max-w-[1240px] flex-1 px-6 py-8">
            {fromSearch && selectedIcpId ? (
              <SellerPicker
                options={sellerOptions}
                value={seller}
                loading={sellerLoading}
                reading={analyzing}
                onPick={(site) => void pickSeller(site)}
                onReadSite={canEditCompany ? (url) => void startAnalyze(url, "review") : undefined}
              />
            ) : null}
            <ProfileReview key={seller ?? "own"} profile={profile} onField={setProfileField} />
          </div>
          <SetupFooter onBack={() => setStep("website")} hint="Next: who to target">
            <button type="button" className={LIME_BTN} onClick={() => void saveProfileAndContinue()} disabled={savingProfile}>
              {savingProfile ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {savingProfile ? "Saving…" : "Looks good, continue"} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </SetupFooter>
        </div>
      ) : null}

      {step === "icp" && workspaceId ? (
        <div className="flex min-h-[calc(100vh-7.5rem)] flex-col">
          <div className="mx-auto w-full max-w-[1240px] flex-1 px-6 py-8">
            <IcpReview
              workspaceId={workspaceId}
              icps={icps}
              selectedId={selectedIcpId}
              onSelect={(id) => {
                setSelectedIcpId(id);
                setPreview(null);
              }}
              mode={icpMode}
              onMode={setIcpMode}
              site={(profile?.website_url || savedProfile?.website_url || "").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")}
            >
              <div className="space-y-4">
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
                  aria-invalid={describeText.length > ICP_TEXT_LIMIT}
                  className={describeText.length > ICP_TEXT_LIMIT ? "border-red-300 focus-visible:ring-red-200" : undefined}
                />
                <div className="mt-3 flex items-center justify-between gap-3">
                  <CharCount value={describeText} limit={ICP_TEXT_LIMIT} />
                  <Button onClick={() => void draftFromText()} disabled={drafting || !describeText.trim() || describeText.length > ICP_TEXT_LIMIT} className="gap-2">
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
                      About <span className="font-semibold">{preview.total.toLocaleString()}</span> people match
                      {preview.sample.length ? <span className="text-gray-500"> · showing {preview.sample.length}</span> : null}.
                    </p>
                    {preview.sample.length ? (
                      <div className="mt-3 max-h-[420px] overflow-auto rounded-lg border border-gray-100 dark:border-border">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 bg-gray-50 text-[10px] uppercase tracking-[0.06em] text-gray-400 dark:bg-muted">
                            <tr>
                              <th className="px-3 py-2 font-medium">Person</th>
                              <th className="px-3 py-2 font-medium">Company</th>
                              <th className="hidden px-3 py-2 font-medium sm:table-cell">Location</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 dark:divide-border">
                            {preview.sample.map((p, i) => (
                              <tr key={i}>
                                <td className="px-3 py-2">
                                  <span className="block font-medium text-gray-800 dark:text-foreground">{[p.first_name, p.last_name].filter(Boolean).join(" ")}</span>
                                  <span className="text-gray-500">{p.title}</span>
                                </td>
                                <td className="px-3 py-2 text-gray-700 dark:text-foreground">{p.company}</td>
                                <td className="hidden px-3 py-2 text-gray-500 sm:table-cell">{p.location}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    <p className="mt-2 text-[11px] text-gray-400">Names unlock when the segment runs. Everyone it finds shows on the segment.</p>
                  </div>
                ) : previewing ? (
                  <p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Finding who matches…</p>
                ) : (
                  <p className="text-xs text-gray-500">
                    {icpMode === "manual"
                      ? "Preview saves this ICP and counts the people who match."
                      : "Check how many people match before you launch."}
                  </p>
                )}
              </Panel>
            ) : null}

              </div>
            </IcpReview>
          </div>
          <SetupFooter onBack={() => setStep(profile ? "profile" : "website")} hint="Next: mailboxes and budget">
            <button
              type="button"
              className={LIME_BTN}
              onClick={() => void continueFromIcp()}
              disabled={savingIcp || icpMode === "describe" || (icpMode === "suggested" && !selectedIcpId)}
            >
              {savingIcp ? "Saving…" : "Continue"} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </SetupFooter>
        </div>
      ) : null}

      {step === "launch" && workspaceId ? (
        <LaunchPlan
          workspaceId={workspaceId}
          icp={selectedIcp}
          backLabel={fromSearch ? "Back to results" : "Back"}
          onBack={() => setStep(fromSearch ? "website" : "icp")}
        />
      ) : null}
    </div>
  );
}

AutopilotSetupPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default AutopilotSetupPage;
