// event-management/frontend/components/onboarding/index.tsx
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import { PageLoader } from "@/components/ui/loader";
import toast from "react-hot-toast";
import { onboardingService } from "@/lib/onboardingService";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { getWorkspaceScheduledDeletionRedirect } from "@/lib/workspaceScheduledDeletion";
import {
  consumePendingPlanSegment,
  getPlanSegmentFromMe,
  resolvePlanSegmentFromQuery,
} from "@/lib/authConfig";
import IdealCustomerProfile from "./IdealCustomerProfile";
import GoalsSetup from "./GoalsSetup";
import IndividualBusinessCardSetup, {
  IndividualBusinessCardFormData,
} from "./IndividualBusinessCardSetup";
import IndividualPlanPaywall from "./IndividualPlanPaywall";
import { ICPFormData } from "./IdealCustomerProfile";
import { GoalsFormData } from "./GoalsSetup";

/**
 * Team onboarding: ICP (1) → Goals (2).
 * Individual: card (1), then straight into the product on the Free plan.
 * The pay step (2) only appears when the backend still requires a
 * subscription (OLAI_FREE_PLAN_ENABLED off).
 */
const TEAM_MAX_STEP = 2;
const INDIVIDUAL_FREE_MAX_STEP = 1;
const INDIVIDUAL_PAYWALL_MAX_STEP = 2;

function fallbackCompanyName(email: string, displayName: string): string {
  const base = (displayName || email.split("@")[0] || "My").trim();
  return `${base}'s Workspace`;
}

async function resolveCompanyName(
  current: string,
  {
    me,
    onboardingData,
    email,
    displayName,
  }: {
    me?: Record<string, unknown> | null;
    onboardingData?: Record<string, unknown> | null;
    email: string;
    displayName: string;
  },
): Promise<string> {
  if (current.trim()) return current.trim();

  const companyBlock = onboardingData?.company as
    | Record<string, unknown>
    | undefined;
  const fromOnboarding =
    typeof companyBlock?.name === "string" ? companyBlock.name.trim() : "";
  if (fromOnboarding) return fromOnboarding;

  const activeWorkspace = me?.active_workspace as
    | Record<string, unknown>
    | undefined;
  const fromWorkspace =
    typeof activeWorkspace?.name === "string"
      ? activeWorkspace.name.trim()
      : "";
  if (fromWorkspace) return fromWorkspace;

  const user = me?.user as Record<string, unknown> | undefined;
  const fromUser =
    typeof user?.company === "string" ? user.company.trim() : "";
  if (fromUser) return fromUser;

  if (email) {
    try {
      const suggested = await apiClient.suggestCompany(email);
      if (suggested?.suggestion?.trim()) {
        return suggested.suggestion.trim();
      }
    } catch {
      // fall through to local default
    }
  }

  return fallbackCompanyName(email, displayName);
}

export default function OnboardingFlow() {
  const router = useRouter();
  const { data: session, status } = useSession();

  const [companyName, setCompanyName] = useState("");
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [icpData, setIcpData] = useState<ICPFormData | null>(null);
  const [goalsData, setGoalsData] = useState<GoalsFormData | null>(null);
  const [planSegment, setPlanSegment] = useState<"individual" | "team" | null>(
    null,
  );

  const [currentStep, setCurrentStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [isRouterReady, setIsRouterReady] = useState(false);
  const [checkingOnboardingStatus, setCheckingOnboardingStatus] = useState(true);
  const [checkoutHint, setCheckoutHint] = useState<string | null>(null);
  const [payOnly, setPayOnly] = useState(false);
  /** Backend still gates individuals behind a subscription (Free plan off). */
  const [requiresPayment, setRequiresPayment] = useState(false);
  /** Prevents full-page remount when NextAuth refetches session on window focus. */
  const bootstrapDoneRef = useRef(false);
  const checkoutHandledRef = useRef(false);

  const isIndividual = planSegment === "individual";
  const maxStep = isIndividual
    ? requiresPayment
      ? INDIVIDUAL_PAYWALL_MAX_STEP
      : INDIVIDUAL_FREE_MAX_STEP
    : TEAM_MAX_STEP;

  useEffect(() => {
    if (router.isReady) {
      const step = parseInt(router.query.step as string, 10);
      if (step && !isNaN(step) && step >= 1) {
        setCurrentStep(step);
      }
      setIsRouterReady(true);
    }
  }, [router.isReady, router.query.step]);

  useEffect(() => {
    if (!planSegment) return;
    if (currentStep > maxStep) {
      setCurrentStep(1);
    }
  }, [planSegment, currentStep, maxStep]);

  const goToStep = (step: number) => {
    const next = Math.min(Math.max(step, 1), maxStep);
    setCurrentStep(next);
    router.push(
      {
        pathname: router.pathname,
        query: { ...router.query, step: next },
      },
      undefined,
      { shallow: true },
    );
  };

  useEffect(() => {
    if (status === "unauthenticated") {
      bootstrapDoneRef.current = false;
      router.push("/login");
    }
  }, [status, router]);

  useEffect(() => {
    if (status !== "authenticated" || !session || !router.isReady) {
      if (status !== "loading" && status !== "authenticated") {
        setCheckingOnboardingStatus(false);
      }
      return;
    }

    // Session object identity changes on window-focus refetch; skip re-bootstrap.
    if (bootstrapDoneRef.current) {
      return;
    }

    let cancelled = false;

    const checkOnboardingStatus = async () => {
      const userId = session?.user?.email || (session?.user as any)?.id;
      if (userId) {
        onboardingService.initForUser(userId);
      }

      try {
        setCheckingOnboardingStatus(true);

        let me = await apiClient.getMe();
        if (cancelled) return;

        const onboardingResponse = await apiClient
          .fetch("/v1/onboarding/")
          .catch(() => null);
        if (cancelled) return;

        // GET /v1/onboarding/ returns { success, data: { is_completed, company, ... } }
        const onboardingData =
          onboardingResponse?.data &&
          typeof onboardingResponse.data === "object" &&
          ("is_completed" in onboardingResponse.data ||
            "company" in onboardingResponse.data)
            ? onboardingResponse.data
            : onboardingResponse;

        const scheduledRedirect = getWorkspaceScheduledDeletionRedirect(me);
        if (scheduledRedirect) {
          router.replace(scheduledRedirect);
          return;
        }

        const exempt = Boolean(me?.user?.workspace_onboarding_exempt);
        if (exempt) {
          onboardingService.resetData();
          const wsId = me?.active_workspace?.id;
          if (wsId) {
            router.replace(workspacePath(wsId, "/dashboard"));
          } else {
            router.replace("/");
          }
          return;
        }

        if (onboardingData?.is_completed) {
          const ws = me?.active_workspace;
          const needsPay =
            Boolean(ws?.individual_requires_subscription) &&
            !Boolean(me?.user?.workspace_onboarding_exempt);
          if (needsPay && ws?.id) {
            setWorkspaceId(String(ws.id));
            setRequiresPayment(true);
            setPlanSegment("individual");
            const requestedStep = parseInt(router.query.step as string, 10);
            if (requestedStep === 1) {
              setPayOnly(false);
              setCurrentStep(1);
            } else {
              setPayOnly(true);
              setCurrentStep(2);
            }
            bootstrapDoneRef.current = true;
            setCheckingOnboardingStatus(false);
            return;
          }
          onboardingService.resetData();
          bootstrapDoneRef.current = true;
          const wsId = me?.active_workspace?.id;
          if (wsId) {
            const segment = getPlanSegmentFromMe(me);
            router.replace(
              workspacePath(
                wsId,
                segment === "individual" ? "/business-card" : "/discover",
              ),
            );
          } else {
            router.replace("/");
          }
          return;
        }

        // Resolve / sync plan segment from signup intent
        const fromQuery = resolvePlanSegmentFromQuery(router.query);
        const pending = consumePendingPlanSegment();
        const intent: "individual" | "team" =
          fromQuery === "team" || pending === "team"
            ? "team"
            : "individual";
        let segment = getPlanSegmentFromMe(me);

        if (!segment || (intent === "team" && segment !== "team")) {
          try {
            me = await apiClient.syncPlanSegment({
              plan_segment: intent,
              plan: intent === "team" ? "team" : undefined,
              sales_allow: intent === "team",
            });
            if (cancelled) return;
            segment = getPlanSegmentFromMe(me) || intent;
          } catch {
            segment = getPlanSegmentFromMe(me) || intent;
          }
        }

        if (cancelled) return;

        const paymentRequired = Boolean(
          me?.active_workspace?.individual_requires_subscription,
        );
        setRequiresPayment(paymentRequired);
        setPlanSegment(
          segment === "team" || segment === "individual"
            ? segment
            : "individual",
        );

        const savedICPData = onboardingService.getICPData();
        if (savedICPData) {
          setIcpData(savedICPData);
        }

        const savedGoalsData = onboardingService.getGoalsData();
        if (savedGoalsData) {
          setGoalsData(savedGoalsData);
        }

        const name =
          onboardingData?.company?.name ||
          me?.active_workspace?.name ||
          me?.user?.company ||
          "";

        const resolvedName = name
          ? String(name).trim()
          : await resolveCompanyName("", {
              me,
              onboardingData,
              email: session?.user?.email || "",
              displayName: session?.user?.name || "",
            });
        if (cancelled) return;

        if (resolvedName) {
          setCompanyName(resolvedName);
          onboardingService.setCompanyData({
            companyName: resolvedName,
            industry: onboardingData?.company?.industry || "",
            companySizes: onboardingData?.company?.company_sizes || [],
            website: onboardingData?.company?.website || "",
            jobTitle: onboardingData?.profile?.job_title || "",
          });
        }

        const wsId = me?.active_workspace?.id;
        if (wsId) {
          setWorkspaceId(String(wsId));
        }

        onboardingService.setProfileData({
          fullName: session?.user?.name || "",
          workEmail: session?.user?.email || "",
          jobTitle: onboardingData?.profile?.job_title || "",
          photo: null,
        });

        // Paywall mode only: individual with a saved card draft → resume on
        // pay step. Do NOT skip the card step just because payment is
        // still required. On the Free plan there is no step 2.
        const resolvedSeg =
          segment === "team" || segment === "individual"
            ? segment
            : "individual";
        if (resolvedSeg === "individual" && paymentRequired) {
          const hasCardDraft = Boolean(onboardingService.getBusinessCard());
          // Server-side progress covers a resume link opened on another
          // device, where the local card draft does not exist.
          const serverSaysPayment =
            onboardingResponse?.olai_resume_step === "payment" &&
            router.query.step !== "1";
          if (hasCardDraft || serverSaysPayment) {
            setCurrentStep(2);
          }
        }

        bootstrapDoneRef.current = true;
      } catch (error: any) {
        if (cancelled) return;
        if (
          error.message?.includes("404") ||
          error.message?.includes("not found")
        ) {
          console.log("No existing onboarding data found on backend");
        }
        setPlanSegment((prev) => prev || "individual");
        bootstrapDoneRef.current = true;
      } finally {
        if (!cancelled) {
          setCheckingOnboardingStatus(false);
        }
      }
    };

    checkOnboardingStatus();

    return () => {
      cancelled = true;
    };
    // session identity changes on focus refetch; bootstrapDoneRef skips re-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- router methods are stable enough here
  }, [status, session, router.isReady]);

  useEffect(() => {
    if (!isRouterReady || !planSegment || planSegment !== "individual") return;
    if (!router.isReady) return;
    const checkout = String(router.query.checkout || "");
    if (!checkout || checkoutHandledRef.current) return;

    if (checkout === "cancelled") {
      checkoutHandledRef.current = true;
      setCheckoutHint("Checkout was cancelled. Choose a plan to continue.");
      setCurrentStep(2);
      const { checkout: _c, ...rest } = router.query;
      router.replace(
        { pathname: router.pathname, query: { ...rest, step: 2 } },
        undefined,
        { shallow: true },
      );
      return;
    }

    if (checkout !== "success") return;
    checkoutHandledRef.current = true;
    setCurrentStep(2);
    setCheckoutHint("Confirming your subscription…");

    let cancelled = false;

    const waitForActiveSubscription = async (wsId: string) => {
      const maxAttempts = 12;
      for (let i = 0; i < maxAttempts; i++) {
        if (cancelled) return false;
        const billing = await apiClient
          .getWorkspaceBilling(wsId)
          .catch(() => null);
        if (billing?.has_active_subscription) return true;
        await new Promise((r) => setTimeout(r, 1500));
      }
      return false;
    };

    const run = async () => {
      const wsId =
        workspaceId ||
        (await apiClient
          .getMe()
          .then((m) => m?.active_workspace?.id)
          .catch(() => null));
      if (cancelled) return;
      if (!wsId) {
        setCheckoutHint("Workspace not found. Try choosing a plan again.");
        return;
      }
      setWorkspaceId(String(wsId));
      const ok = await waitForActiveSubscription(String(wsId));
      if (cancelled) return;
      if (!ok) {
        setCheckoutHint(
          "Payment is still processing. Refresh in a moment, or choose a plan again.",
        );
        return;
      }
      setCheckoutHint(null);

      const onboardingResponse = await apiClient
        .fetch("/v1/onboarding/")
        .catch(() => null);
      if (cancelled) return;
      const onboardingData =
        onboardingResponse?.data &&
        typeof onboardingResponse.data === "object" &&
        "is_completed" in onboardingResponse.data
          ? onboardingResponse.data
          : onboardingResponse;

      if (onboardingData?.is_completed || payOnly) {
        onboardingService.resetData();
        router.replace(
          workspacePath(String(wsId), "/home?welcome=1"),
        );
        return;
      }

      setLoading(true);
      try {
        const card = onboardingService.getBusinessCard();
        const userFullName =
          (card?.full_name || "").trim() || session?.user?.name || "";
        const userEmail =
          (card?.work_email || "").trim() || session?.user?.email || "";
        const [me, freshOnboarding] = await Promise.all([
          apiClient.getMe(),
          apiClient.fetch("/v1/onboarding/").catch(() => null),
        ]);
        if (cancelled) return;
        const freshData =
          freshOnboarding?.data &&
          typeof freshOnboarding.data === "object" &&
          ("is_completed" in freshOnboarding.data ||
            "company" in freshOnboarding.data)
            ? freshOnboarding.data
            : freshOnboarding;
        const resolvedCompanyName = await resolveCompanyName(
          (card?.company_name || "").trim() || companyName,
          {
            me,
            onboardingData: freshData,
            email: userEmail,
            displayName: userFullName,
          },
        );
        if (cancelled) return;
        setCompanyName(resolvedCompanyName);
        onboardingService.setCompanyData({
          companyName: resolvedCompanyName,
          industry: "",
          companySizes: [],
          website: "",
          jobTitle: card?.designation || "",
        });
        onboardingService.setProfileData({
          fullName: userFullName || resolvedCompanyName,
          workEmail: userEmail,
          jobTitle: card?.designation || "",
          photo: null,
        });
        if (!card) {
          onboardingService.saveBusinessCard(null);
        }
        onboardingService.setCalendarData(null);
        const validation = onboardingService.validateData({ shortFlow: true });
        if (!validation.isValid) {
          throw new Error(validation.errors.join(", "));
        }
        const response = await onboardingService.completeOnboarding();
        if (cancelled) return;
        toast.success("You're all set");
        const meAfter = await apiClient.getMe();
        const workspace =
          response?.data?.workspace_id ||
          response?.workspace_id ||
          meAfter?.active_workspace?.id ||
          wsId;
        router.push(
          workspacePath(String(workspace), "/home?welcome=1"),
        );
      } catch (error: any) {
        if (cancelled) return;
        console.error(error);
        toast.error(error?.message || "Failed completing onboarding");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isRouterReady,
    planSegment,
    router.isReady,
    router.query.checkout,
    workspaceId,
    payOnly,
    companyName,
    session?.user?.name,
    session?.user?.email,
  ]);

  if (!isRouterReady || checkingOnboardingStatus || !planSegment) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <PageLoader />
      </div>
    );
  }

  const finishToWorkspace = async (response: any) => {
    const me = await apiClient.getMe();
    const workspace =
      response?.data?.workspace_id ||
      response?.workspace_id ||
      me?.active_workspace?.id ||
      null;

    if (!workspace) {
      throw new Error("Workspace not found after onboarding");
    }

    const dest =
      planSegment === "individual"
        ? workspacePath(workspace, "/business-card")
        : workspacePath(workspace, "/discover");
    router.push(dest);
  };

  const submitCompleteOnboarding = async (opts?: {
    keepBusinessCard?: boolean;
    companyNameOverride?: string;
    fullNameOverride?: string;
    emailOverride?: string;
    jobTitleOverride?: string;
  }) => {
    const userFullName =
      (opts?.fullNameOverride || "").trim() ||
      session?.user?.name ||
      "";
    const userEmail =
      (opts?.emailOverride || "").trim() || session?.user?.email || "";

    const [me, onboardingResponse] = await Promise.all([
      apiClient.getMe(),
      apiClient.fetch("/v1/onboarding/").catch(() => null),
    ]);

    const onboardingData =
      onboardingResponse?.data &&
      typeof onboardingResponse.data === "object" &&
      ("is_completed" in onboardingResponse.data ||
        "company" in onboardingResponse.data)
        ? onboardingResponse.data
        : onboardingResponse;

    const resolvedCompanyName = await resolveCompanyName(
      (opts?.companyNameOverride || "").trim() || companyName,
      {
        me,
        onboardingData,
        email: userEmail,
        displayName: userFullName,
      },
    );

    setCompanyName(resolvedCompanyName);

    onboardingService.setCompanyData({
      companyName: resolvedCompanyName,
      industry: "",
      companySizes: [],
      website: "",
      jobTitle: opts?.jobTitleOverride || "",
    });

    onboardingService.setProfileData({
      fullName: userFullName || resolvedCompanyName,
      workEmail: userEmail,
      jobTitle:
        opts?.jobTitleOverride ||
        onboardingService.getBusinessCard()?.designation ||
        "",
      photo: null,
    });

    if (icpData) {
      onboardingService.setICPData(icpData);
    }

    if (goalsData) {
      onboardingService.setGoalsData(goalsData);
    }

    if (!opts?.keepBusinessCard) {
      onboardingService.saveBusinessCard(null);
    }
    onboardingService.setCalendarData(null);

    const validation = onboardingService.validateData({ shortFlow: true });
    if (!validation.isValid) {
      throw new Error(validation.errors.join(", "));
    }

    return onboardingService.completeOnboarding();
  };

  const handleICP = (formData: ICPFormData) => {
    setIcpData(formData);
    onboardingService.setICPData(formData);
    toast.success("Ideal customer profile saved");
    goToStep(2);
  };

  const handleGoals = async (formData: GoalsFormData) => {
    try {
      setLoading(true);
      setGoalsData(formData);
      onboardingService.setGoalsData(formData);

      toast.success("Goals information saved");

      const response = await submitCompleteOnboarding();
      await finishToWorkspace(response);
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || "Failed completing onboarding");
    } finally {
      setLoading(false);
    }
  };

  // The card draft stays client-side until payment; tell the backend the step
  // is done so an incomplete-signup reminder links to payment, not the card.
  const reportCardStepDone = () => {
    void apiClient.recordOlaiOnboardingProgress("card_done").catch(() => null);
  };

  /** Free plan: the card step is the last one — finish and open the product. */
  const finishIndividualOnFreePlan = async (
    card: IndividualBusinessCardFormData | null,
  ) => {
    const response = await submitCompleteOnboarding({
      keepBusinessCard: Boolean(card),
      companyNameOverride: card?.company_name || "",
      fullNameOverride: card?.full_name || "",
      emailOverride: card?.work_email || "",
      jobTitleOverride: card?.designation || "",
    });
    onboardingService.resetData();
    const me = await apiClient.getMe();
    const workspace =
      response?.data?.workspace_id ||
      response?.workspace_id ||
      me?.active_workspace?.id ||
      workspaceId;
    if (!workspace) {
      throw new Error("Workspace not found after onboarding");
    }
    toast.success("You're all set");
    router.push(workspacePath(String(workspace), "/home?welcome=1"));
  };

  const handleIndividualCard = async (
    formData: IndividualBusinessCardFormData,
  ) => {
    try {
      setLoading(true);
      onboardingService.saveBusinessCard(formData);
      const company = formData.company_name?.trim() || "";
      if (company) {
        setCompanyName(company);
        onboardingService.setCompanyData({
          companyName: company,
          industry: "",
          companySizes: [],
          website: "",
          jobTitle: formData.designation || "",
        });
      }
      onboardingService.setProfileData({
        fullName: formData.full_name || session?.user?.name || "",
        workEmail: formData.work_email || session?.user?.email || "",
        jobTitle: formData.designation || "",
        photo: null,
      });
      reportCardStepDone();
      if (!requiresPayment) {
        await finishIndividualOnFreePlan(formData);
        return;
      }
      toast.success("Business card saved");
      goToStep(2);
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || "Failed saving business card");
    } finally {
      setLoading(false);
    }
  };

  const handleIndividualSkip = async () => {
    onboardingService.saveBusinessCard(null);
    reportCardStepDone();
    if (!requiresPayment) {
      try {
        setLoading(true);
        await finishIndividualOnFreePlan(null);
      } catch (error: any) {
        console.error(error);
        toast.error(error?.message || "Failed completing onboarding");
      } finally {
        setLoading(false);
      }
      return;
    }
    toast.success("You can set up your card later");
    goToStep(2);
  };

  const renderStep = () => {
    if (isIndividual) {
      if (requiresPayment && currentStep >= 2) {
        return (
          <IndividualPlanPaywall
            workspaceId={workspaceId}
            loading={loading}
            checkoutHint={checkoutHint}
            onBack={() => {
              setPayOnly(false);
              setCheckoutHint(null);
              goToStep(1);
            }}
          />
        );
      }
      return (
        <IndividualBusinessCardSetup
          onComplete={handleIndividualCard}
          onSkip={handleIndividualSkip}
          loading={loading}
          initialName={session?.user?.name || ""}
          initialEmail={session?.user?.email || ""}
          initialCompany={companyName}
          workspaceId={workspaceId}
          totalSteps={requiresPayment ? INDIVIDUAL_PAYWALL_MAX_STEP : 1}
        />
      );
    }

    switch (currentStep) {
      case 1:
        return (
          <IdealCustomerProfile
            onComplete={handleICP}
            loading={loading}
            initialData={icpData || {}}
          />
        );
      case 2:
        return (
          <GoalsSetup
            onComplete={handleGoals}
            onBack={() => goToStep(1)}
            loading={loading}
            initialData={goalsData || {}}
          />
        );
      default:
        return (
          <IdealCustomerProfile
            onComplete={handleICP}
            loading={loading}
            initialData={icpData || {}}
          />
        );
    }
  };

  return (
    <div className="h-full min-h-0 overflow-y-auto font-poppins">
      {companyName ? (
        <p className="sr-only">Setting up {companyName}</p>
      ) : null}
      {renderStep()}
    </div>
  );
}
