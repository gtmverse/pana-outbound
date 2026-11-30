import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import apiClient from "../lib/apiClient";
import { isPublicSignupEnabled } from "../lib/authConfig";

export default function DomainAccessPage() {
  const router = useRouter();
  const [message, setMessage] = useState("Processing…");
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    if (!router.isReady) return;

    const approveRaw = router.query.approve_token;
    const declineRaw = router.query.decline_token;
    const approveToken = Array.isArray(approveRaw)
      ? approveRaw[0]
      : approveRaw;
    const declineToken = Array.isArray(declineRaw)
      ? declineRaw[0]
      : declineRaw;

    if (!approveToken && !declineToken) {
      setDetailError("This link is invalid or incomplete.");
      setMessage("");
      return;
    }

    let cancelled = false;

    (async () => {
      try {
        const body = approveToken
          ? { approve_token: approveToken }
          : { decline_token: declineToken };
        const res = await apiClient.domainAccessRespond(body);
        if (!cancelled) {
          setMessage(res.message || "Done.");
          setDetailError("");
        }
      } catch (e) {
        if (!cancelled) {
          setDetailError(e.message || "Something went wrong.");
          setMessage("");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router.isReady, router.query]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-12 bg-white">
      <div className="max-w-md w-full text-center space-y-4">
        <h1 className="text-xl font-semibold text-[#1a1a1a]">
          Workspace access request
        </h1>
        {message ? (
          <p className="text-sm text-[#4a4a4a] leading-relaxed">{message}</p>
        ) : null}
        {detailError ? (
          <p className="text-sm text-red-600 leading-relaxed">{detailError}</p>
        ) : null}
        {isPublicSignupEnabled() ? (
          <Link
            href="/signup"
            className="inline-block text-sm font-medium text-[#3f96ff] underline"
          >
            Back to signup
          </Link>
        ) : (
          <Link
            href="/login"
            className="inline-block text-sm font-medium text-[#3f96ff] underline"
          >
            Back to sign in
          </Link>
        )}
      </div>
    </div>
  );
}
