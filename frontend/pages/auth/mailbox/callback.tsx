// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";
import { PageLoader } from "@/components/ui/loader";
import { apiClient } from "@/lib/apiClient";
import {
  clearMailboxOAuthSession,
  mailboxOAuthRedirectUri,
  readMailboxOAuthProvider,
  readMailboxOAuthReturnRel,
  readMailboxOAuthWorkspaceId,
} from "@/lib/mailboxOAuth";
import { workspacePath } from "@/lib/workspacePath";

export default function MailboxOAuthCallbackPage() {
  const router = useRouter();

  useEffect(() => {
    const run = async () => {
      const workspaceId = readMailboxOAuthWorkspaceId();
      const provider = readMailboxOAuthProvider();
      const { code, state, error } = router.query;
      const returnPath = workspaceId
        ? workspacePath(workspaceId, readMailboxOAuthReturnRel() || "/settings/integrations")
        : "/";

      if (error || !code || typeof code !== "string" || !workspaceId || !provider) {
        clearMailboxOAuthSession();
        router.push(`${returnPath}?mailbox=error`);
        return;
      }

      try {
        await apiClient.completeMailboxOAuth(workspaceId, {
          provider,
          code,
          state: typeof state === "string" ? state : "",
          redirect_uri: mailboxOAuthRedirectUri(),
        });
        clearMailboxOAuthSession();
        router.push(`${returnPath}?mailbox=connected`);
      } catch (err) {
        console.error("Mailbox OAuth failed:", err);
        clearMailboxOAuthSession();
        router.push(`${returnPath}?mailbox=error`);
      }
    };

    if (router.isReady) run();
  }, [router, router.isReady, router.query]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <PageLoader />
        <h2 className="text-xl font-semibold text-gray-900 mb-2">
          Connecting mailbox...
        </h2>
        <p className="text-gray-600">Please wait while we complete the connection.</p>
      </div>
    </div>
  );
}
