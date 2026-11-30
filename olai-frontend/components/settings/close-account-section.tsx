import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { signOut, getSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  ArrowRight,
  CreditCard,
  ExternalLink,
  HeartHandshake,
  Info,
  Loader2,
  MessageCircleHeart,
  Smartphone,
  Users,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";

const SUPPORT_EMAIL = "support@pana.space";
const APPLE_SUBSCRIPTIONS_URL = "https://apps.apple.com/account/subscriptions";
const GOOGLE_PLAY_SUBSCRIPTIONS_URL = "https://play.google.com/store/account/subscriptions";

type Store = "stripe" | "app_store" | "play_store" | "mobile";

type ActiveSubscription = {
  workspace_id: string;
  store: Store;
  plan_tier?: string;
  renews_at?: string | null;
};

type Eligibility = {
  eligible: boolean;
  blockers: { type: string; workspace_id?: string; workspace_name?: string; member_count?: number }[];
  active_subscription: ActiveSubscription | null;
};

const STORE_INFO: Record<
  Store,
  { label: string; where: string; how: string; url?: string; icon: typeof CreditCard }
> = {
  stripe: {
    label: "Card (Stripe)",
    where: "billed to your card on the web",
    how: "Open Billing and cancel your plan there.",
    icon: CreditCard,
  },
  app_store: {
    label: "Apple App Store",
    where: "billed through your Apple ID",
    how: "On your iPhone: Settings → your name → Subscriptions → Pana Olai → Cancel.",
    url: APPLE_SUBSCRIPTIONS_URL,
    icon: Smartphone,
  },
  play_store: {
    label: "Google Play",
    where: "billed through your Google account",
    how: "In the Play Store: profile → Payments & subscriptions → Subscriptions → Pana Olai → Cancel.",
    url: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
    icon: Smartphone,
  },
  mobile: {
    label: "App Store or Google Play",
    where: "billed through your mobile app store",
    how: "Cancel it in the App Store (iPhone) or Google Play (Android) subscriptions page.",
    url: APPLE_SUBSCRIPTIONS_URL,
    icon: Smartphone,
  },
};

const REASONS = [
  { value: "not_using", label: "I’m not using it enough" },
  { value: "missing_feature", label: "It’s missing something I need" },
  { value: "too_hard", label: "It’s too hard to use" },
  { value: "switching", label: "I’m switching to another app" },
  { value: "other", label: "Something else" },
] as const;

function formatDate(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

/** Luminous, floating badge used at the top of each pop-up. */
function DialogBadge({ tone, children }: { tone: "rose" | "amber"; children: React.ReactNode }) {
  const isRose = tone === "rose";
  return (
    <div className="relative mx-auto mb-4 flex items-center justify-center">
      {/* Ambient soft glow aura */}
      <div
        aria-hidden
        className={cn(
          "absolute h-20 w-20 rounded-full blur-xl opacity-60",
          isRose ? "bg-rose-400/25" : "bg-gradient-to-br from-[#FF5722]/20 to-amber-400/25",
        )}
      />

      {/* Outer frosted ring */}
      <div
        className={cn(
          "relative flex h-16 w-16 items-center justify-center rounded-2xl p-1 shadow-[0_8px_24px_-4px_rgba(0,0,0,0.08)] ring-1 transition-transform duration-300",
          isRose
            ? "bg-gradient-to-b from-rose-50 to-rose-100/60 ring-rose-200/60 text-rose-600"
            : "bg-gradient-to-b from-[#FFF7ED] via-[#FFF0E5] to-[#FFE8D6] ring-orange-200/70 text-[#E56339]",
        )}
      >
        <div
          className={cn(
            "flex h-full w-full items-center justify-center rounded-xl bg-white/80 shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.95)] backdrop-blur-xs",
            isRose ? "text-rose-600" : "text-[#E56339]",
          )}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function StoreInfo({ sub, compact = false }: { sub: ActiveSubscription; compact?: boolean }) {
  const info = STORE_INFO[sub.store] ?? STORE_INFO.mobile;
  const Icon = info.icon;
  const renews = formatDate(sub.renews_at);
  return (
    <div
      className={cn(
        "flex gap-3 rounded-2xl border border-orange-200/70 bg-gradient-to-br from-[#FFF9F5] via-[#FFF3EB]/80 to-white text-left shadow-xs",
        compact ? "p-3" : "p-4",
      )}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#E56339] shadow-xs ring-1 ring-[#E56339]/20">
        <Icon className="h-4.5 w-4.5" strokeWidth={2.2} />
      </span>
      <div className="min-w-0 text-sm">
        <p className="font-semibold text-neutral-900">
          Active plan · {info.label}
        </p>
        <p className="text-neutral-600">
          Your subscription is {info.where}
          {renews ? ` and renews on ${renews}` : ""}.
        </p>
        {!compact && <p className="mt-1 text-[13px] leading-relaxed text-neutral-500">{info.how}</p>}
      </div>
    </div>
  );
}

export function CloseAccountSection({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [checking, setChecking] = useState(false);
  const [dialog, setDialog] = useState<"subscription" | "blocked" | "confirm" | null>(null);
  const [reason, setReason] = useState<string>("");
  const [detail, setDetail] = useState("");
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = (await apiClient.getAccountCloseEligibility()) as Eligibility;
      setEligibility(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sub = eligibility?.active_subscription ?? null;

  const startDelete = async () => {
    setChecking(true);
    const data = await load();
    setChecking(false);
    if (!data) {
      toast.error("Couldn’t check your account. Please try again.");
      return;
    }
    if (data.active_subscription) setDialog("subscription");
    else if (!data.eligible) setDialog("blocked");
    else {
      setReason("");
      setDetail("");
      setDialog("confirm");
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      const session = await getSession();
      const refreshToken =
        session && "refreshToken" in session
          ? (session as { refreshToken?: string }).refreshToken
          : undefined;
      await apiClient.closeAccount({
        reason,
        detail: reason === "other" ? detail : "",
        refreshToken,
      });
      setDialog(null);
      toast.success("Your account has been deleted. Take care!");
      await apiClient.logout();
      await signOut({ redirect: false });
      router.replace("/login?deleted=1");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn’t delete your account");
      void load();
    } finally {
      setDeleting(false);
    }
  };

  const goToBilling = () => {
    setDialog(null);
    router.push(workspacePath(sub?.workspace_id || workspaceId, "/settings/billing"));
  };

  const storeInfo = sub ? STORE_INFO[sub.store] ?? STORE_INFO.mobile : null;
  const sharedBlocker = eligibility?.blockers.find((b) => b.type === "shared_workspace");

  return (
    <section className="mt-10 border-t border-gray-200 pt-8">
      <h2 className="text-base font-semibold text-gray-900">Delete your account</h2>

      {/* Stay card */}
      <div className="relative mt-4 overflow-hidden rounded-2xl border border-orange-200/60 bg-gradient-to-br from-[#FFF9F5] via-[#FFF3EB]/80 to-white p-5 shadow-[0_4px_24px_-4px_rgba(229,99,57,0.08)] sm:p-6">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full bg-[#FF5722]/15 blur-2xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-12 left-1/3 h-36 w-36 rounded-full bg-[#EA580C]/10 blur-2xl"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-[#E56339] shadow-[0_4px_14px_rgba(229,99,57,0.12)] ring-1 ring-[#E56339]/20">
            <HeartHandshake className="h-6 w-6" strokeWidth={2.2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-neutral-900 tracking-[-0.01em]">
              We’d really like you to stay.
            </p>
            <p className="mt-0.5 text-[13.5px] leading-relaxed text-neutral-600">
              If something isn’t working for you, tell us and we’ll try to fix it.
            </p>
          </div>
          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Help with Pana Olai")}`}
            className="group relative inline-flex shrink-0 items-center gap-2.5 rounded-full bg-gradient-to-r from-[#FF5722] via-[#E56339] to-[#EA580C] py-2 pl-2 pr-4 text-[14px] font-semibold text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.4),0_8px_20px_-4px_rgba(229,99,57,0.42)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[inset_0_1px_1px_rgba(255,255,255,0.5),0_12px_28px_-4px_rgba(229,99,57,0.52)] active:translate-y-0 active:scale-[0.98]"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/25 shadow-[inset_0_1.5px_2px_rgba(255,255,255,0.65),0_2px_6px_rgba(0,0,0,0.08)] ring-1 ring-white/40 backdrop-blur-md transition-transform duration-200 ease-out group-hover:scale-105">
              <MessageCircleHeart className="h-4.5 w-4.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.15)]" strokeWidth={2.4} />
            </div>
            <span className="tracking-[-0.01em]">Talk to us</span>
          </a>
        </div>
      </div>

      {/* Leave */}
      <p className="mt-5 max-w-xl text-sm leading-relaxed text-gray-500">
        If you still want to leave, deleting your account permanently removes your cards,
        contacts, notes, events, expenses and forms. It happens right away and can’t be undone.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={startDelete}
          disabled={checking}
          className="rounded-full border-red-200 px-5 text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
        >
          {checking && <Loader2 className="h-4 w-4 animate-spin" />}
          Delete my account
        </Button>
        {sub && storeInfo && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs text-amber-800 ring-1 ring-amber-200">
            <Info className="h-3.5 w-3.5" />
            Active plan on {storeInfo.label}. Cancel it first.
          </span>
        )}
      </div>

      {/* Pop-up: subscription still active */}
      <Dialog open={dialog === "subscription"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="overflow-hidden rounded-[28px] border border-black/[0.08] bg-white p-6 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.18)] sm:p-7 sm:max-w-md">
          <div className="pt-1 text-center">
            <DialogBadge tone="amber">
              <CreditCard className="h-6 w-6" strokeWidth={2.2} />
            </DialogBadge>
            <DialogTitle className="text-[20px] font-bold tracking-tight text-neutral-900">
              We’re sorry to see you go
            </DialogTitle>
            <DialogDescription className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-neutral-600">
              You still have an active Pana Olai subscription. Cancel it first, then you can
              delete your account.
            </DialogDescription>
          </div>
          {sub && <StoreInfo sub={sub} />}
          <div className="mt-2 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              className="h-11 rounded-full border-neutral-200 px-5 text-[14px] font-semibold text-neutral-700 shadow-xs transition-all hover:bg-neutral-50 hover:border-neutral-300 active:scale-[0.98]"
              onClick={() => setDialog(null)}
            >
              Keep my account
            </Button>
            {sub && sub.store !== "stripe" && storeInfo?.url ? (
              <Button
                asChild
                className="h-11 rounded-full bg-gradient-to-r from-[#FF5722] via-[#E56339] to-[#EA580C] px-6 text-[14px] font-semibold text-white shadow-[0_6px_20px_-3px_rgba(229,99,57,0.4)] transition-all hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-3px_rgba(229,99,57,0.5)] active:translate-y-0 active:scale-[0.98]"
              >
                <a href={storeInfo.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2">
                  <span>Manage in {sub.store === "app_store" ? "App Store" : "Google Play"}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            ) : (
              <Button
                className="h-11 rounded-full bg-gradient-to-r from-[#FF5722] via-[#E56339] to-[#EA580C] px-6 text-[14px] font-semibold text-white shadow-[0_6px_20px_-3px_rgba(229,99,57,0.4)] transition-all hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-3px_rgba(229,99,57,0.5)] active:translate-y-0 active:scale-[0.98]"
                onClick={goToBilling}
              >
                Go to billing
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Pop-up: blocked for another reason (shared workspace / already scheduled) */}
      <Dialog open={dialog === "blocked"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="overflow-hidden rounded-[28px] border border-black/[0.08] bg-white p-6 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.18)] sm:p-7 sm:max-w-md">
          <div className="pt-1 text-center">
            <DialogBadge tone="amber">
              <Info className="h-6 w-6" strokeWidth={2.3} />
            </DialogBadge>
            <DialogTitle className="text-[20px] font-bold tracking-tight text-neutral-900">
              One thing first
            </DialogTitle>
            <DialogDescription className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-neutral-600">
              {sharedBlocker
                ? `You cannot delete your account while you own an active workspace shared with your team.`
                : "Your account is already scheduled for deletion. Check your email for details."}
            </DialogDescription>
          </div>

          {sharedBlocker && (
            <div className="mt-3 rounded-2xl border border-orange-200/70 bg-gradient-to-br from-[#FFF9F5] via-[#FFF3EB]/80 to-white p-3.5 shadow-xs">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#E56339] shadow-xs ring-1 ring-[#E56339]/20">
                  <Users className="h-4.5 w-4.5" strokeWidth={2.2} />
                </span>
                <div className="min-w-0 flex-1 text-left">
                  <p className="text-[13.5px] font-semibold text-neutral-900 truncate">
                    “{sharedBlocker.workspace_name}”
                  </p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-neutral-600">
                    Shared with {sharedBlocker.member_count} other {sharedBlocker.member_count === 1 ? "person" : "people"}. Remove team members or transfer ownership before deleting.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            {sharedBlocker && (
              <Button
                asChild
                variant="outline"
                className="h-11 rounded-full border-neutral-200 px-5 text-[14px] font-semibold text-neutral-700 shadow-xs transition-all hover:bg-neutral-50 hover:border-neutral-300 active:scale-[0.98]"
              >
                <Link
                  href={workspacePath(sharedBlocker.workspace_id || workspaceId, "/settings/team")}
                  onClick={() => setDialog(null)}
                  className="inline-flex items-center gap-2"
                >
                  <Users className="h-4 w-4 text-neutral-500" />
                  <span>Manage team</span>
                </Link>
              </Button>
            )}
            <Button
              className="h-11 rounded-full bg-gradient-to-r from-[#FF5722] via-[#E56339] to-[#EA580C] px-6 text-[14px] font-semibold text-white shadow-[0_6px_20px_-3px_rgba(229,99,57,0.4)] transition-all hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-3px_rgba(229,99,57,0.5)] active:translate-y-0 active:scale-[0.98]"
              onClick={() => setDialog(null)}
            >
              Got it
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Pop-up: final confirmation */}
      <Dialog open={dialog === "confirm"} onOpenChange={(o) => !o && !deleting && setDialog(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto rounded-[28px] border border-black/[0.08] bg-white p-6 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.18)] sm:p-7 sm:max-w-md">
          <div className="pt-1 text-center">
            <DialogBadge tone="rose">
              <HeartHandshake className="h-6 w-6" strokeWidth={2.2} />
            </DialogBadge>
            <DialogTitle className="text-[20px] font-bold tracking-tight text-neutral-900">
              Are you sure you want to leave?
            </DialogTitle>
            <DialogDescription className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-neutral-600">
              We don’t want to see you go. Once you delete your account, every card, contact and
              note you’ve saved in Olai is gone for good.
            </DialogDescription>
          </div>

          <fieldset className="mt-3">
            <legend className="mb-2 text-sm font-semibold text-neutral-900">
              Before you go, what made you decide to leave?
            </legend>
            <div className="space-y-2" role="radiogroup">
              {REASONS.map((r) => {
                const active = reason === r.value;
                return (
                  <label
                    key={r.value}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-[13.5px] font-medium transition-all",
                      active
                        ? "border-[#E56339] bg-gradient-to-r from-[#FFF5EE] to-[#FFF8F4] text-neutral-900 shadow-xs ring-1 ring-[#E56339]/20"
                        : "border-neutral-200/80 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50/80",
                    )}
                  >
                    <input
                      type="radio"
                      name="leave-reason"
                      value={r.value}
                      checked={active}
                      onChange={() => setReason(r.value)}
                      className="sr-only"
                    />
                    <span
                      aria-hidden
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                        active ? "border-[#E56339]" : "border-neutral-300",
                      )}
                    >
                      <span
                        className={cn(
                          "h-2 w-2 rounded-full bg-[#E56339] transition-transform",
                          active ? "scale-100" : "scale-0",
                        )}
                      />
                    </span>
                    {r.label}
                  </label>
                );
              })}
            </div>
            {reason === "other" && (
              <Textarea
                autoFocus
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                maxLength={2000}
                rows={3}
                placeholder="Tell us a little more…"
                aria-label="Something else"
                className="mt-2.5 rounded-2xl border-neutral-200 focus-visible:ring-[#E56339] animate-in fade-in slide-in-from-top-1"
              />
            )}
          </fieldset>

          <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              className="h-11 rounded-full px-5 text-[14px] font-semibold text-red-600 hover:bg-red-50 hover:text-red-700 active:scale-[0.98]"
              onClick={confirmDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
              Delete my account
            </Button>
            <Button
              className="h-11 rounded-full bg-gradient-to-r from-[#FF5722] via-[#E56339] to-[#EA580C] px-6 text-[14px] font-semibold text-white shadow-[0_6px_20px_-3px_rgba(229,99,57,0.4)] transition-all hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-3px_rgba(229,99,57,0.5)] active:translate-y-0 active:scale-[0.98]"
              onClick={() => setDialog(null)}
              disabled={deleting}
            >
              Keep my account
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
