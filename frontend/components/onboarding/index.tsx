import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import { PageLoader } from "@/components/ui/loader";
import toast from "react-hot-toast";
import { onboardingService } from "@/lib/onboardingService";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { getWorkspaceScheduledDeletionRedirect } from "@/lib/workspaceScheduledDeletion";
import IdealCustomerProfile from "./IdealCustomerProfile";
import GoalsSetup from "./GoalsSetup";
import { ICPFormData } from "./IdealCustomerProfile";
import { GoalsFormData } from "./GoalsSetup";

/**
 * New workspaces finish onboarding automatically and land on the agent home.
 * The ICP (1) → Goals (2) steps only show if that auto-complete fails.
 */
const MAX_STEP = 2;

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
  const [ready, setReady] = useState(false);

  const [currentStep, setCurrentStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [isRouterReady, setIsRouterReady] = useState(false);
  const [checkingOnboardingStatus, setCheckingOnboardingStatus] = useState(true);
  /** Prevents full-page remount when NextAuth refetches session on window focus. */
  const bootstrapDoneRef = useRef(false);

  const maxStep = MAX_STEP;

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
    if (currentStep > maxStep) {
      setCurrentStep(1);
    }
  }, [currentStep, maxStep]);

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
    let redirecting = false;

    const checkOnboardingStatus = async () => {
      const userId = session?.user?.email || (session?.user as any)?.id;
      if (userId) {
        onboardingService.initForUser(userId);
      }

      try {
        setCheckingOnboardingStatus(true);

        const me = await apiClient.getMe();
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
          redirecting = true;
          router.replace(scheduledRedirect);
          return;
        }

        const exempt = Boolean(me?.user?.workspace_onboarding_exempt);
        if (exempt) {
          redirecting = true;
          onboardingService.resetData();
          const wsId = me?.active_workspace?.id;
          if (wsId) {
            router.replace(workspacePath(wsId, "/home"));
          } else {
            router.replace("/");
          }
          return;
        }

        if (onboardingData?.is_completed) {
          redirecting = true;
          onboardingService.resetData();
          bootstrapDoneRef.current = true;
          const wsId = me?.active_workspace?.id;
          if (wsId) {
            router.replace(workspacePath(wsId, "/home"));
          } else {
            router.replace("/");
          }
          return;
        }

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

        // No onboarding steps for a new workspace: complete it and go
        // straight to the agent home.
        if (!session?.user?.name && resolvedName) {
          onboardingService.setProfileData({
            fullName: resolvedName,
            workEmail: session?.user?.email || "",
            jobTitle: onboardingData?.profile?.job_title || "",
            photo: null,
          });
        }
        const validation = onboardingService.validateData({ shortFlow: true });
        if (!validation.isValid) {
          throw new Error(validation.errors.join(", "));
        }
        const response = await onboardingService.completeOnboarding();
        if (cancelled) return;
        const workspace =
          response?.data?.workspace_id || response?.workspace_id || wsId;
        bootstrapDoneRef.current = true;
        redirecting = true;
        router.replace(
          workspace ? workspacePath(String(workspace), "/home") : "/",
        );
      } catch (error: any) {
        if (cancelled) return;
        if (
          error.message?.includes("404") ||
          error.message?.includes("not found")
        ) {
          console.log("No existing onboarding data found on backend");
        }
        bootstrapDoneRef.current = true;
      } finally {
        if (!cancelled && !redirecting) {
          setReady(true);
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

  if (!isRouterReady || checkingOnboardingStatus || !ready) {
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

    // The agent home opens on "enter your website" for a new workspace.
    router.push(workspacePath(workspace, "/home"));
  };

  const submitCompleteOnboarding = async (opts?: {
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
      jobTitle: opts?.jobTitleOverride || "",
      photo: null,
    });

    if (icpData) {
      onboardingService.setICPData(icpData);
    }

    if (goalsData) {
      onboardingService.setGoalsData(goalsData);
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

  const renderStep = () => {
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
