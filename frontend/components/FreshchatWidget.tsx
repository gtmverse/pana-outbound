"use client";

import { useEffect, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import {
  isFreshchatEnabled,
  onSupportChatOpenRequest,
  setChatLauncherMode,
  useChatLauncherMode,
} from "@/lib/chatLauncherPref";

/**
 * Freshchat support widget for logged-in workspace users.
 * Never loaded on public tenant pages (event landing, forms, business cards, IQ):
 * their visitors are our customers' attendees, not our customers.
 * Set NEXT_PUBLIC_FRESHCHAT_ENABLED=false to turn it off.
 */
const WIDGET_SRC = "//in.fw-cdn.com/33206093/1948220.js";
const SCRIPT_ID = "freshchat-widget";
const PUBLIC_ROUTE_PREFIXES = ["/e/", "/f/", "/bc/", "/iq/"];

type SessionUser = {
  id?: string | number;
  email?: string | null;
  name?: string | null;
};

type FreshchatWindow = Window & {
  fcWidgetMessengerConfig?: Record<string, unknown>;
  fcWidget?: {
    destroy?: () => void;
    open?: () => void;
    close?: () => void;
    isOpen?: () => boolean;
    on?: (event: string, cb: (payload?: { count?: number }) => void) => void;
    user?: { clear?: () => Promise<unknown> | void };
  };
};

export function FreshchatWidget() {
  const { data: session, status } = useSession();
  const { pathname } = useRouter();

  const user = session?.user as SessionUser | undefined;
  const isPublicRoute = PUBLIC_ROUTE_PREFIXES.some((p) => `${pathname}/`.startsWith(p));
  const shouldLoad =
    isFreshchatEnabled() && status === "authenticated" && user?.id != null && !isPublicRoute;

  useEffect(() => {
    if (!shouldLoad || document.getElementById(SCRIPT_ID)) return;

    const w = window as FreshchatWindow;
    const [firstName, ...rest] = (user?.name || "").trim().split(/\s+/);
    // Read by the widget on load to identify the user. No `email` field: Freshworks
    // rejects messages ("Contact is not unique", errorCode 32) when a contact with that
    // email already exists under another identity. Email as externalId still shows who
    // is chatting and, unlike our numeric user id, is the same person in every environment.
    w.fcWidgetMessengerConfig = {
      externalId: (user?.email || "").trim().toLowerCase() || String(user?.id),
      firstName: firstName || undefined,
      lastName: rest.join(" ") || undefined,
      config: {
        // We draw our own launcher (below); the window keeps a calm, branded header.
        headerProperty: {
          hideChatButton: true,
          appName: "Pana Support",
          // Under /images/ (public): the chat iframe has no session, so other paths redirect to login.
          // PNG, because Freshchat doesn't render SVG avatars.
          appLogo: `${window.location.origin}/images/pana-chat-logo.png`,
          // Flat soft indigo with dark text. No backgroundImage: Freshchat tiles it behind the messages too.
          backgroundColor: "#EEF2FF",
          foregroundColor: "#111827",
        },
        content: {
          headers: {
            chat: "Chat with our team",
            channel_response: { online: "Typically replies in a few minutes", offline: "We'll reply by email soon" },
          },
          placeholders: { reply_field: "Write a message…" },
        },
      },
    };

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = WIDGET_SRC;
    script.async = true;
    script.setAttribute("chat", "true");
    document.body.appendChild(script);
  }, [shouldLoad, user?.id, user?.email, user?.name]);

  // Logout: drop the visitor's conversation so the next user on this browser starts clean.
  useEffect(() => {
    if (status !== "unauthenticated") return;
    const w = window as FreshchatWindow;
    if (!w.fcWidget) return;
    w.fcWidget.user?.clear?.();
    w.fcWidget.destroy?.();
    document.getElementById(SCRIPT_ID)?.remove();
    delete w.fcWidget;
  }, [status]);

  return shouldLoad ? <ChatLauncher /> : null;
}

/**
 * Our own chat button: opens the Freshchat window and shows unread replies.
 * People can tuck it into a slim edge tab (×) or turn it off from the user menu,
 * since on smaller desktops it covers buttons in the bottom-right corner.
 */
function ChatLauncher() {
  const mode = useChatLauncherMode();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    let bound = false;
    const bind = () => {
      const fc = (window as FreshchatWindow).fcWidget;
      if (bound || !fc?.on) return false;
      bound = true;
      fc.on("widget:opened", () => {
        setOpen(true);
        setUnread(0);
      });
      fc.on("widget:closed", () => setOpen(false));
      fc.on("unreadCount:notify", (data) => setUnread(Number(data?.count) || 0));
      setReady(true);
      return true;
    };
    if (bind()) return;
    const timer = window.setInterval(() => bind() && window.clearInterval(timer), 400);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!waiting || !ready) return;
    setWaiting(false);
    (window as FreshchatWindow).fcWidget?.open?.();
  }, [waiting, ready]);

  // "Contact support" in the user menu opens the chat even when the launcher is hidden.
  useEffect(
    () =>
      onSupportChatOpenRequest(() => {
        const fc = (window as FreshchatWindow).fcWidget;
        if (ready && fc) fc.open?.();
        else setWaiting(true);
      }),
    [ready],
  );

  const toggle = () => {
    const fc = (window as FreshchatWindow).fcWidget;
    if (!ready || !fc) {
      setWaiting(true);
      return;
    }
    if (fc.isOpen?.()) fc.close?.();
    else fc.open?.();
  };

  const hasUnread = unread > 0 && !open;
  // Hidden still surfaces the full button for an unread reply (or while connecting), so replies aren't missed.
  if (mode === "hidden" && !hasUnread && !waiting) return null;

  if (mode === "collapsed" && !waiting) {
    return (
      <button
        type="button"
        onClick={() => setChatLauncherMode("expanded")}
        aria-label={hasUnread ? `Show chat button (${unread} unread)` : "Show chat button"}
        title="Show chat"
        className={cn(
          "group fixed bottom-24 right-0 z-[2147483000] flex h-11 w-2 items-center justify-center overflow-hidden rounded-l-lg",
          "bg-gradient-to-b from-indigo-500 to-violet-600 text-white shadow-[0_6px_18px_-6px_rgba(99,84,233,0.6)]",
          "opacity-70 transition-all duration-200 ease-out hover:w-8 hover:opacity-100 focus-visible:w-8 focus-visible:opacity-100",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 cursor-pointer",
          open && "pointer-events-none opacity-0",
        )}
      >
        <MessageCircle className="h-4 w-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
        {hasUnread ? (
          <span className="absolute left-0.5 top-1 h-1.5 w-1.5 rounded-full bg-gray-900 ring-1 ring-white" />
        ) : null}
      </button>
    );
  }

  return (
    <div
      className={cn(
        "group/launcher fixed bottom-5 right-5 z-[2147483000] transition-all duration-300 ease-out",
        // Freshchat's window has its own close button, so ours steps aside while it's open.
        open && "pointer-events-none translate-y-2 scale-90 opacity-0",
      )}
    >
      <button
        type="button"
        onClick={toggle}
        aria-label="Chat with us"
        className={cn(
          "group relative flex h-12 items-center overflow-hidden rounded-full pl-3.5 pr-3.5",
          "bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white ring-1 ring-white/25",
          "shadow-[0_10px_30px_-8px_rgba(234,88,12,0.6)] transition-all duration-300 ease-out",
          "hover:-translate-y-0.5 hover:pr-5 hover:shadow-[0_14px_36px_-8px_rgba(234,88,12,0.7)]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 cursor-pointer",
        )}
      >
        <MessageCircle className={cn("h-5 w-5 shrink-0", waiting && "animate-pulse")} />
        <span className="max-w-0 whitespace-nowrap text-sm font-medium opacity-0 transition-all duration-300 group-hover:ml-2 group-hover:max-w-[8rem] group-hover:opacity-100">
          {waiting ? "Connecting…" : "Chat with us"}
        </span>
      </button>
      {hasUnread ? (
        <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-gray-900 px-1 text-[11px] font-semibold text-white ring-2 ring-white">
          {unread > 9 ? "9+" : unread}
        </span>
      ) : null}
      {/* Tuck the launcher into an edge tab. Shown on hover/focus so it doesn't add clutter.
          Not offered when the launcher is turned off and only showing for an unread reply. */}
      {mode === "hidden" ? null : (
      <button
        type="button"
        onClick={() => setChatLauncherMode("collapsed")}
        aria-label="Minimize chat button"
        title="Minimize"
        className={cn(
          "absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full",
          "bg-white text-gray-500 shadow ring-1 ring-gray-200 hover:text-gray-900 cursor-pointer",
          "dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-700 dark:hover:text-white",
          "opacity-0 transition-opacity duration-150 group-hover/launcher:opacity-100 focus-visible:opacity-100",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300",
        )}
      >
        <X className="h-3 w-3" />
      </button>
      )}
    </div>
  );
}
