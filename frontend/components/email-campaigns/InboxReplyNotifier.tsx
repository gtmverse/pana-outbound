// @ts-nocheck
import { useEffect, useRef } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Linkedin, Mail, X } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { useInboxUnread } from "@/lib/useInboxUnread";
import { workspacePath } from "@/lib/workspacePath";

const SEEN_KEY = (ws) => `pana:inbox-last-seen:${ws}`;

function readSeen(ws) {
  try {
    return window.localStorage.getItem(SEEN_KEY(ws));
  } catch {
    return null;
  }
}

function writeSeen(ws, iso) {
  try {
    window.localStorage.setItem(SEEN_KEY(ws), iso);
  } catch {
    // Private mode etc. — we just fall back to in-memory tracking.
  }
}

const ts = (iso) => (iso ? Date.parse(iso) || 0 : 0);

function leadName(t) {
  return t?.lead?.display_name || t?.lead?.email || "A lead";
}

function inboxHref(ws, threadId) {
  return `${workspacePath(ws, "/email-campaigns/inbox")}?thread=${encodeURIComponent(threadId)}`;
}

function showDesktopNotification(ws, fresh, router) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  // In the foreground the toast is enough.
  if (document.visibilityState === "visible" && document.hasFocus()) return;

  const first = fresh[0];
  const title =
    fresh.length === 1
      ? `New reply from ${leadName(first)}`
      : `${fresh.length} new replies in your inbox`;
  const body =
    fresh.length === 1
      ? first.snippet || first.subject || "Open Pana Outbound to answer."
      : fresh
          .slice(0, 3)
          .map(leadName)
          .join(", ") + (fresh.length > 3 ? "…" : "");
  try {
    const n = new Notification(title, {
      body,
      icon: "/favicon-96x96.png",
      tag: `pana-inbox-${ws}`,
    });
    n.onclick = () => {
      window.focus();
      router.push(fresh.length === 1 ? inboxHref(ws, first.id) : workspacePath(ws, "/email-campaigns/inbox"));
      n.close();
    };
  } catch {
    // Some browsers (e.g. Android Chrome) only allow notifications via a service worker.
  }
}

function showToast(ws, fresh, router) {
  const first = fresh[0];
  const Icon = first.channel === "linkedin" ? Linkedin : Mail;
  const title =
    fresh.length === 1
      ? `New reply from ${leadName(first)}`
      : `${fresh.length} new replies`;
  const body =
    fresh.length === 1
      ? first.snippet || first.subject || ""
      : fresh.slice(0, 3).map(leadName).join(", ") + (fresh.length > 3 ? "…" : "");
  const href =
    fresh.length === 1 ? inboxHref(ws, first.id) : workspacePath(ws, "/email-campaigns/inbox");

  toast.custom(
    (t) => (
      <div
        className={`pointer-events-auto flex w-[360px] max-w-[calc(100vw-32px)] items-start gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-lg dark:border-border dark:bg-card ${
          t.visible ? "animate-in fade-in-0 slide-in-from-top-2" : "animate-out fade-out-0"
        }`}
      >
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Icon className="h-4 w-4" />
        </span>
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => {
            toast.dismiss(t.id);
            router.push(href);
          }}
        >
          <p className="truncate text-sm font-semibold text-gray-900 dark:text-foreground">{title}</p>
          {body ? (
            <p className="mt-0.5 line-clamp-2 text-xs text-gray-600 dark:text-muted-foreground">{body}</p>
          ) : null}
          <p className="mt-1 text-xs font-medium text-primary">Open inbox</p>
        </button>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => toast.dismiss(t.id)}
          className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-muted"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    ),
    { id: `inbox-new-${ws}`, duration: 8000, position: "top-right" },
  );
}

/**
 * Watches for new campaign replies anywhere in the app: toast in the
 * foreground, desktop notification when the tab is in the background.
 */
export default function InboxReplyNotifier() {
  const router = useRouter();
  const { data: me } = useSWR("user-profile", () => apiClient.getMe());
  const ws = me?.active_workspace?.id;
  const { threads, loaded } = useInboxUnread(ws);
  const seenRef = useRef({ ws: null, at: 0 });

  useEffect(() => {
    if (!ws || !loaded) return;
    if (seenRef.current.ws !== ws) {
      const stored = ts(readSeen(ws));
      // First visit on this browser: start from now, don't replay old replies.
      const newest = Math.max(0, ...threads.map((t) => ts(t.last_inbound_at)));
      seenRef.current = { ws, at: stored || newest };
      if (!stored && newest) writeSeen(ws, new Date(newest).toISOString());
    }
    const since = seenRef.current.at;
    const fresh = threads.filter((t) => ts(t.last_inbound_at) > since);
    if (!fresh.length) return;

    const newest = Math.max(...fresh.map((t) => ts(t.last_inbound_at)));
    seenRef.current.at = newest;
    writeSeen(ws, new Date(newest).toISOString());

    showToast(ws, fresh, router);
    showDesktopNotification(ws, fresh, router);
  }, [ws, loaded, threads, router]);

  return null;
}
