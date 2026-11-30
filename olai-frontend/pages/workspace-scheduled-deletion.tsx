import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { signOut } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { mutate } from "swr";
import { Button } from "@/components/ui/button";
import apiClient from "@/lib/apiClient";
import { clearLastWorkspaceId } from "@/lib/lastWorkspace";

const SUPPORT_EMAIL = "support@pana.space";

function formatDeletionDate(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return "the scheduled date";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default function WorkspaceScheduledDeletionPage() {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(true);
  const didSignOut = useRef(false);

  const deletionDate = router.isReady
    ? formatDeletionDate(router.query.date)
    : "the scheduled date";

  useEffect(() => {
    if (didSignOut.current) return;
    didSignOut.current = true;

    (async () => {
      try {
        clearLastWorkspaceId();
        await apiClient.logout();
        await signOut({ redirect: false });
        await mutate("user-profile", undefined, { revalidate: false });
      } catch (error) {
        console.error("Failed to clear session after workspace deletion:", error);
        try {
          await signOut({ redirect: false });
        } catch {
          // best-effort
        }
      } finally {
        setSigningOut(false);
      }
    })();
  }, []);

  if (signingOut) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-muted-foreground" />
          <p className="mt-4 text-sm text-muted-foreground">Signing you out…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full rounded-xl border bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-gray-900">
          This workspace is scheduled for permanent deletion
        </h1>
        <p className="mt-4 text-sm text-muted-foreground leading-relaxed">
          on <strong>{deletionDate}</strong>.
        </p>
        <p className="mt-4 text-sm text-muted-foreground leading-relaxed">
          All access has been revoked and you have been signed out.
        </p>
        <p className="mt-4 text-sm text-muted-foreground leading-relaxed">
          If this was a mistake, contact support at{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="font-medium text-orange-600 hover:underline"
          >
            {SUPPORT_EMAIL}
          </a>{" "}
          and we can restore it before {deletionDate}.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Button asChild className="flex-1">
            <a href={`mailto:${SUPPORT_EMAIL}`}>Contact support</a>
          </Button>
          {/* <Button asChild variant="outline" className="flex-1">
            <Link href="/login">Sign in</Link>
          </Button> */}
        </div>
      </div>
    </div>
  );
}
