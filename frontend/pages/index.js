import { getToken } from "next-auth/jwt";
import { useEffect } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { ensureLastWorkspaceValid, setLastWorkspaceId } from "@/lib/lastWorkspace";
import { getWorkspaceScheduledDeletionRedirect } from "@/lib/workspaceScheduledDeletion";
import MarketingHomePage from "@/components/marketing/MarketingHomePage";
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
      router.replace(workspacePath(id, "/home"));
      return;
    }

    router.replace("/onboarding");
  }, [userData, router, guest]);

  if (guest) {
    return <MarketingHomePage />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-white">
      <img
        src="/images/pana-space-icon.svg"
        alt="thalir"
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
  // Read the session cookie directly (like proxy.ts) instead of getSession(),
  // which fetches NEXTAUTH_URL over HTTP and reports "logged out" whenever the
  // app runs on a different host/port than NEXTAUTH_URL.
  const secret = process.env.NEXTAUTH_SECRET;
  const token =
    (await getToken({ req: context.req, secret, secureCookie: true })) ||
    (await getToken({ req: context.req, secret, secureCookie: false }));

  if (!token) {
    return { props: { guest: true } };
  }

  const user = token.user || {};
  if (!user.is_signup_completed && !user.workspace_onboarding_exempt) {
    return {
      redirect: {
        destination: "/onboarding",
        permanent: false,
      },
    };
  }

  return { props: { guest: false } };
}
