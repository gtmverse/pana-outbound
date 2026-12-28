/**
 * Shown on the integrations page when it was opened in a new tab from
 * autopilot setup ("?from=setup"): tells the user to go back to the setup tab,
 * where their progress is kept and the new account is picked up.
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { ArrowLeft, CheckCircle2, X } from "lucide-react";
import { cn } from "@/lib/utils";

const FLAG = "autopilot_setup_return";
const CONNECTED = "autopilot_setup_return_connected";
/** Fire on window when a mailbox or LinkedIn account is connected on this page. */
export const SETUP_CONNECTED_EVENT = "outbound:setup-connected";

export function SetupReturnBanner() {
  const router = useRouter();
  const [active, setActive] = useState(false);
  const [connected, setConnected] = useState(false);
  const [closeFailed, setCloseFailed] = useState(false);

  // The flag lives in this tab's sessionStorage, so it survives the Google /
  // Microsoft sign-in redirect and the clean-up of the URL afterwards.
  useEffect(() => {
    if (!router.isReady) return;
    try {
      if (router.query.from === "setup") sessionStorage.setItem(FLAG, "1");
      if (sessionStorage.getItem(FLAG) !== "1") return;
      setActive(true);
      if (router.query.mailbox === "connected") sessionStorage.setItem(CONNECTED, "1");
      setConnected(sessionStorage.getItem(CONNECTED) === "1");
    } catch {
      if (router.query.from === "setup") setActive(true);
    }
  }, [router.isReady, router.query.from, router.query.mailbox]);

  useEffect(() => {
    const onConnected = () => {
      try {
        if (sessionStorage.getItem(FLAG) !== "1") return;
        sessionStorage.setItem(CONNECTED, "1");
      } catch {
        /* storage unavailable */
      }
      setConnected(true);
    };
    window.addEventListener(SETUP_CONNECTED_EVENT, onConnected);
    return () => window.removeEventListener(SETUP_CONNECTED_EVENT, onConnected);
  }, []);

  const dismiss = () => {
    try {
      sessionStorage.removeItem(FLAG);
      sessionStorage.removeItem(CONNECTED);
    } catch {
      /* storage unavailable */
    }
    setActive(false);
  };

  const closeTab = () => {
    window.close();
    // Browsers only let a page close a tab a script opened; say what to do instead.
    window.setTimeout(() => setCloseFailed(true), 300);
  };

  if (!active) return null;
  return (
    <div
      role="status"
      className={cn(
        "mb-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm",
        connected
          ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-100"
          : "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-100",
      )}
    >
      {connected ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <ArrowLeft className="mt-0.5 h-4 w-4 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {connected ? "Connected. Go back to your campaign setup." : "You opened this from your campaign setup."}
        </p>
        <p className="mt-0.5 text-xs opacity-80">
          {connected
            ? "Switch back to the setup tab: your progress is saved there and the new account is already selected."
            : "Connect your mailbox or LinkedIn here, then switch back to the setup tab. Your progress is saved there."}
          {closeFailed ? " Close this tab from the browser's tab bar." : ""}
        </p>
      </div>
      {connected ? (
        <button
          type="button"
          onClick={closeTab}
          className="shrink-0 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
        >
          Close this tab
        </button>
      ) : null}
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="shrink-0 rounded p-1 opacity-60 hover:opacity-100">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
