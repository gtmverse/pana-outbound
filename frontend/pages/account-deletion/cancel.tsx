import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import toast from "react-hot-toast";
import { Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import apiClient from "@/lib/apiClient";

export default function CancelAccountDeletionPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "success" | "error">(
    "loading",
  );
  const [message, setMessage] = useState("");

  useEffect(() => {
    const token = router.query.token;
    if (!router.isReady) return;
    if (!token || Array.isArray(token)) {
      setStatus("error");
      setMessage("Invalid cancellation link.");
      return;
    }

    (async () => {
      try {
        const response = await apiClient.cancelAccountDeletion(token);
        setStatus("success");
        setMessage(
          (response as { message?: string })?.message ||
            "Account deletion cancelled. Your account is active again.",
        );
        toast.success("Account deletion cancelled");
      } catch (err) {
        setStatus("error");
        setMessage(
          err instanceof Error
            ? err.message
            : "Invalid or expired cancellation link.",
        );
      }
    })();
  }, [router.isReady, router.query.token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full rounded-xl border bg-white p-8 text-center shadow-sm">
        {status === "loading" && (
          <>
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-muted-foreground" />
            <p className="mt-4 text-sm text-muted-foreground">
              Cancelling account deletion…
            </p>
          </>
        )}
        {status === "success" && (
          <>
            <CheckCircle2 className="mx-auto h-10 w-10 text-green-600" />
            <h1 className="mt-4 text-xl font-semibold text-gray-900">
              Deletion cancelled
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">{message}</p>
            <Button asChild className="mt-6">
              <Link href="/login">Sign in</Link>
            </Button>
          </>
        )}
        {status === "error" && (
          <>
            <h1 className="text-xl font-semibold text-gray-900">
              Unable to cancel
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">{message}</p>
            <Button asChild variant="outline" className="mt-6">
              <Link href="/login">Back to sign in</Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
