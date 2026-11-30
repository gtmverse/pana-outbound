import { useEffect } from "react";
import { useRouter } from "next/router";
import { signIn } from "next-auth/react";

const startedCodes = new Set();

function firstQueryValue(value) {
  if (value == null) return "";
  return (Array.isArray(value) ? value[0] : value).trim();
}

/**
 * Marketing-site signup lands here with a one-time code.
 * signIn runs on this host so the session cookie is set, then onboarding opens
 * at step 1 (not the paywall shortcut).
 */
export default function AuthComplete() {
  const router = useRouter();

  useEffect(() => {
    if (!router.isReady) return;
    const code = firstQueryValue(router.query.code);
    if (!code) {
      router.replace("/login");
      return;
    }
    if (startedCodes.has(code)) return;
    startedCodes.add(code);

    (async () => {
      const result = await signIn("credentials", {
        handoff_code: code,
        redirect: false,
      });
      if (result?.error || !result?.ok) {
        router.replace("/login?message=AccountCreated");
        return;
      }
      router.replace("/onboarding/");
    })();
  }, [router, router.isReady, router.query.code]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-6">
      <p className="text-sm font-medium text-[#6f6f6f]">Signing you in…</p>
    </div>
  );
}
