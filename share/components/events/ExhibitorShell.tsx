"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, LayoutGrid, LogOut, Menu, X, type LucideIcon } from "lucide-react";
import { clearExhibitorToken, exhibitorFetch, type AccountPayload } from "@/lib/exhibitorApi";
import { cn } from "@/lib/utils";

/*
 * Exhibitor portal chrome, styled like the main Pana app: the sign-in pages
 * follow the product login page; signed-in pages follow the app's cards,
 * tabs and buttons.
 */

const LOGO_SRC = "/images/pana-space.svg";

/** Centered sign-in style page (sign in, invite, reset). */
export function ExhibitorAuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-6 py-10 sm:px-10">
      <div className="flex w-full max-w-[390px] flex-col items-center gap-8">
        <div className="flex flex-col items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO_SRC} alt="Pana" className="h-8 w-auto" />
          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
            Exhibitor portal
          </span>
        </div>
        <div className="flex w-full flex-col items-center gap-3 text-center">
          <h1 className="text-2xl font-medium leading-tight text-[#1a1a1a]">{title}</h1>
          {subtitle ? <div className="text-sm leading-snug text-[#4a4a4a]">{subtitle}</div> : null}
        </div>
        <div className="w-full">{children}</div>
      </div>
    </div>
  );
}

export type ExhibitorNavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  onSelect: () => void;
  badge?: number;
};

// Account and booth list for the sidebar, fetched once per page load.
let accountRequest: Promise<AccountPayload> | null = null;
function loadAccount(): Promise<AccountPayload> {
  if (!accountRequest) {
    accountRequest = exhibitorFetch<AccountPayload>("/auth/me/").catch((err) => {
      accountRequest = null;
      throw err;
    });
  }
  return accountRequest;
}

function initials(text: string): string {
  const parts = text.trim().split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

const navItemClass =
  "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-medium transition-colors";
const navIdleClass = "text-gray-700 hover:bg-gray-100 hover:text-gray-900";
const navActiveClass = "bg-primary text-white hover:bg-primary";

/**
 * Signed-in pages, laid out like the main app: a left sidebar (logo, booths and
 * booth sections, account) and a top bar with the page title, content on the
 * app's grey canvas. On phones the sidebar opens as a drawer.
 */
export function ExhibitorAppLayout({
  title,
  section,
  subtitle,
  actions,
  activeBooth,
  nav,
  children,
}: {
  title?: string;
  /** Small uppercase label after the title, like the app's "TICKETS". */
  section?: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Booth code of the booth being viewed, to expand it in the sidebar. */
  activeBooth?: string;
  /** Sections of the active booth (Leads, Team, …). */
  nav?: ExhibitorNavItem[];
  children: ReactNode;
}) {
  const router = useRouter();
  const [account, setAccount] = useState<AccountPayload | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    loadAccount()
      .then(setAccount)
      .catch(() => {
        // Pages handle a signed-out session themselves.
      });
  }, []);

  const signOut = async () => {
    try {
      await exhibitorFetch("/auth/logout/", { method: "POST" });
    } catch {
      // Signing out locally is enough if the server call fails.
    }
    clearExhibitorToken();
    accountRequest = null;
    router.replace("/exhibitor");
  };

  const who = account?.account.name || account?.account.email || "";

  const renderSidebar = (inDrawer: boolean) => (
    <div className="flex h-full flex-col bg-[#fafafa]">
      <div className={cn("flex h-14 shrink-0 items-center border-b border-[#e5e7eb] px-2", inDrawer && "pr-11")}>
        <Link
          href="/exhibitor/booths"
          className="flex h-full w-full items-center gap-2 rounded-lg bg-[#f8fafb] px-2.5"
          onClick={() => setDrawerOpen(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO_SRC} alt="Pana" className="h-7 w-auto" />
          <span className="ml-auto rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
            Exhibitor
          </span>
        </Link>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-2 pt-3" aria-label="Exhibitor portal">
        <Link
          href="/exhibitor/booths"
          onClick={() => setDrawerOpen(false)}
          className={cn(navItemClass, !activeBooth ? navActiveClass : navIdleClass)}
          aria-current={!activeBooth ? "page" : undefined}
        >
          <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden /> My booths
        </Link>

        {account?.booths.length ? (
          <div className="space-y-1">
            <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Booths</p>
            {account.booths.map((booth) => {
              const open = booth.booth_code === activeBooth;
              return (
                <div key={booth.booth_code}>
                  <Link
                    href={`/exhibitor/b/${booth.booth_code}`}
                    onClick={() => setDrawerOpen(false)}
                    className={cn(navItemClass, navIdleClass, open && "bg-gray-100 text-gray-900")}
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded border border-gray-200 bg-white text-[9px] font-bold text-gray-500">
                      {booth.logo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={booth.logo_url} alt="" className="h-full w-full object-contain" />
                      ) : (
                        booth.company_name.slice(0, 2).toUpperCase()
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {booth.company_name}
                      <span className="block truncate text-[11px] font-normal text-gray-500">{booth.event.name}</span>
                    </span>
                    {open ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-gray-500" aria-hidden />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                    )}
                  </Link>
                  {open && nav?.length ? (
                    <div className="mb-1 ml-[18px] mt-1 space-y-0.5 border-l border-gray-200 pl-2.5">
                      {nav.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            item.onSelect();
                            setDrawerOpen(false);
                          }}
                          aria-current={item.active ? "page" : undefined}
                          className={cn(navItemClass, "h-8", item.active ? navActiveClass : "text-gray-600 hover:bg-gray-100 hover:text-gray-900")}
                        >
                          <item.icon className="h-4 w-4 shrink-0" aria-hidden />
                          <span className="flex-1 truncate">{item.label}</span>
                          {item.badge ? (
                            <span
                              className={cn(
                                "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                                item.active ? "bg-white/20 text-white" : "bg-gray-100 text-gray-500",
                              )}
                            >
                              {item.badge}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </nav>

      <div className="shrink-0 space-y-2 border-t border-[#e5e7eb] p-2">
        {who ? (
          <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
              {initials(who)}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-medium text-gray-900">{account?.account.name || "Exhibitor"}</span>
              <span className="block truncate text-[11px] text-gray-500">{account?.account.email}</span>
            </span>
          </div>
        ) : null}
        <button type="button" onClick={signOut} className={cn(navItemClass, "text-gray-600 hover:bg-gray-100 hover:text-gray-900")}>
          <LogOut className="h-4 w-4 shrink-0" aria-hidden /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-[#e5e7eb] lg:block">{renderSidebar(false)}</aside>

      {drawerOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/30" onClick={() => setDrawerOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">
            {renderSidebar(true)}
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-2 top-3 flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-[#e5e7eb] bg-white px-4 sm:px-6">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setDrawerOpen(true)}
            className="-ml-1 flex h-9 w-9 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <h1 className="truncate text-base font-semibold text-gray-900">{title || "Exhibitor portal"}</h1>
            {section ? (
              <>
                <span className="hidden h-5 w-px shrink-0 bg-gray-200 sm:block" aria-hidden />
                <span className="hidden shrink-0 text-xs font-medium uppercase tracking-wider text-gray-500 sm:block">{section}</span>
              </>
            ) : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
        <main className="space-y-5 px-4 py-6 sm:px-6">
          {subtitle ? <p className="-mt-1 text-sm text-gray-500">{subtitle}</p> : null}
          {children}
        </main>
      </div>
    </div>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-gray-900">{label}</span>
      {children}
      {hint ? <span className="block text-xs text-gray-500">{hint}</span> : null}
    </label>
  );
}

/** Large inputs used on the sign-in style pages (matches the product login). */
export const authInputClass =
  "flex w-full items-center rounded-lg border border-[#e5e7eb] bg-white p-4 text-sm text-[#1a1a1a] placeholder:text-[#6f6f6f] focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500";

/** Standard inputs inside the signed-in app. */
export const inputClass =
  "h-9 w-full rounded-md border border-gray-200 bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

export const selectClass =
  "h-9 rounded-md border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

export const authButtonClass =
  "flex w-full items-center justify-center rounded-lg bg-[#ff5400] p-3 text-sm font-medium text-white transition-all hover:bg-[#e64d00] disabled:cursor-not-allowed disabled:opacity-50";

export const primaryButtonClass =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-white shadow-xs transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50";

export const secondaryButtonClass =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 shadow-xs transition-colors hover:bg-gray-50 hover:text-gray-900 disabled:pointer-events-none disabled:opacity-50";

export const linkClass = "text-sm font-medium text-[#3f96ff] underline underline-offset-2";

export const cardClass = "rounded-xl border border-gray-200/90 bg-white shadow-xs";

export function MetricTile({ label, value, sublabel }: { label: string; value: ReactNode; sublabel?: string }) {
  return (
    <div className={cn(cardClass, "p-3.5")}>
      <p className="text-xs font-medium tracking-tight text-gray-500">{label}</p>
      <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-gray-900">{value}</p>
      {sublabel ? <p className="mt-1 truncate text-[11px] text-gray-400">{sublabel}</p> : null}
    </div>
  );
}

export function Pill({ children, tone }: { children: ReactNode; tone: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", tone)}>
      {children}
    </span>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="w-full rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
      {message}
    </div>
  );
}

export function SuccessNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" className="w-full rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
      {message}
    </div>
  );
}
