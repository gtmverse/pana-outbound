import { getSession } from "next-auth/react";
import { useEffect } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { ensureLastWorkspaceValid, setLastWorkspaceId } from "@/lib/lastWorkspace";
import { getWorkspaceScheduledDeletionRedirect } from "@/lib/workspaceScheduledDeletion";
import MarketingHomePage from "@/components/marketing/MarketingHomePage";
import {
  getPlanSegmentFromMe,
  homeSuffixForPlanSegment,
  peekPendingPlanSegment,
} from "@/lib/authConfig";
import { workspacePath } from "@/lib/workspacePath";

export default function Home({ guest }) {
  const router = useRouter();
  const { data: userData } = useSWR(
    guest ? null : "user-profile",
    () => apiClient.getMe(),
    { revalidateOnFocus: false },
  );

  useEffect(() => {
    if (guest) return;
    if (!userData) return;

    const scheduledRedirect = getWorkspaceScheduledDeletionRedirect(userData);
    if (scheduledRedirect) {
      router.replace(scheduledRedirect);
      return;
    }

    const memberships = userData.memberships ?? [];
    const id = userData.active_workspace?.id;
    ensureLastWorkspaceValid(memberships, id);

    if (id) {
      setLastWorkspaceId(id);
      const segment = getPlanSegmentFromMe(userData);
      const unpaidIndividual =
        segment === "individual" &&
        Boolean(userData.active_workspace?.individual_requires_subscription) &&
        !Boolean(userData.user?.workspace_onboarding_exempt);
      if (unpaidIndividual) {
        router.replace("/onboarding?step=2");
        return;
      }
      const home = homeSuffixForPlanSegment(segment);
      router.replace(workspacePath(id, home));
      return;
    }

    router.replace("/onboarding");
  }, [userData, router, guest]);

  if (guest) {
    return <MarketingHomePage />;
  }

  const planSegment = userData
    ? getPlanSegmentFromMe(userData)
    : peekPendingPlanSegment();
  const individualLoading = planSegment !== "team";

  return (
    <div className="flex min-h-screen items-center justify-center bg-white">
      <img
        src={
          individualLoading
            ? "/images/pana-olai-collapse.svg"
            : "/images/pana-space-icon.svg"
        }
        alt={individualLoading ? "Pana Olai" : "Pana Space"}
        className="h-10 w-10 animate-pulse-scale"
      />

      <style jsx>{`
        @keyframes pulseScale {
          0% {
            transform: scale(1);
            opacity: 0.8;
          }

          50% {
            transform: scale(1.15);
            opacity: 1;
          }

          100% {
            transform: scale(1);
            opacity: 0.8;
          }
        }

        .animate-pulse-scale {
          animation: pulseScale 1.6s ease-in-out infinite;
        }
      `}</style>
    </div>
  );
}

export async function getServerSideProps(context) {
  const session = await getSession(context);

  if (!session) {
    return { props: { guest: true } };
  }

  if (!session.user?.is_signup_completed && !session.user?.workspace_onboarding_exempt) {
    return {
      redirect: {
        destination: "/onboarding",
        permanent: false,
      },
    };
  }

  return { props: { guest: false } };
}
