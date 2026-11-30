import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  ListTodo,
  Share2,
  Minus,
  Smartphone,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import toast from "react-hot-toast";
import useSWR from "swr";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import { DEFAULT_COLORS } from "@/components/business-cards/color-palettes";
import { resolveBusinessCardTemplate } from "@/components/business-cards/templates-config";
import type { BusinessCard } from "@/components/business-cards/types";
import { IndividualCardShareDialog } from "@/components/individual/IndividualCardUtilityPanels";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import apiClient from "@/lib/apiClient";
import { avatarPhotoSrcForDisplay } from "@/lib/avatar-photo-url";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import {
  formatMoney,
  type DashboardTrends,
  type RecentContact,
  type UpcomingMeeting,
} from "@/lib/individualAnalytics";
import {
  updateIndividualFollowUp,
  type IndividualFollowUp,
  type IndividualFollowUpSummary,
} from "@/lib/individualFollowUps";
import { statusLabel, statusPillClass } from "@/lib/lead-statuses";
import { ANDROID_PLAY_STORE_URL, IOS_APP_STORE_URL } from "@/lib/mobileAppStores";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";

type DashboardData = {
  contacts: number;
  meetings: number;
  openFollowUps: number;
  spend: number;
  currency: string;
  upcoming: UpcomingMeeting[];
  recent: RecentContact[];
  followUpItems: IndividualFollowUp[];
  followUps: IndividualFollowUpSummary | null;
  trends: DashboardTrends;
};

type IndividualHomeDashboardProps = {
  workspaceId: string;
  firstName: string;
  data: DashboardData;
  card: BusinessCard | null;
  cards?: BusinessCard[];
  rangeLabel?: string;
  dateFilter?: ReactNode;
  onRefresh: () => void;
};

function mobileStepKey(workspaceId: string) {
  return `olai_home_mobile_app_${workspaceId}`;
}

function formatAgo(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function dueLabel(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const startOf = (day: Date) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const diff = Math.round((startOf(date) - startOf(new Date())) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function meetingWhen(start: string, end: string) {
  const from = new Date(start);
  if (Number.isNaN(from.getTime())) return "";
  const time = (date: Date) =>
    date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const until = end ? new Date(end) : null;
  if (!until || Number.isNaN(until.getTime())) return time(from);
  return `${time(from)} – ${time(until)}`;
}

function meetingDate(start: string) {
  const date = new Date(start);
  if (Number.isNaN(date.getTime())) return null;
  return {
    month: date.toLocaleDateString(undefined, { month: "short" }).toUpperCase(),
    day: String(date.getDate()),
  };
}

function contactRole(contact: RecentContact) {
  const title = contact.jobTitle.trim();
  const company = contact.company.trim();
  if (title && company) return `${title}, ${company}`;
  return title || company || contact.email || "";
}

function cardLabel(card: BusinessCard) {
  return (card.card_title || "").trim() || (card.full_name || "").trim() || "Untitled card";
}

function formatCreditCount(raw: unknown) {
  const n = Number.parseFloat(String(raw ?? ""));
  if (!Number.isFinite(n)) return "—";
  return Math.max(0, Math.round(n)).toLocaleString();
}

function hasTrend(growth?: string | null) {
  const trimmed = (growth || "").trim();
  if (!trimmed || trimmed === "—" || trimmed === "-" || trimmed === "0" || trimmed === "0%") {
    return false;
  }
  return true;
}

function trendKind(growth: string) {
  if (growth === "New") return "positive" as const;
  const numeric = Number.parseFloat(growth.replace(/[+%,]/g, ""));
  if (Number.isNaN(numeric) || numeric === 0) return "neutral" as const;
  return numeric < 0 ? ("negative" as const) : ("positive" as const);
}

function StatTile({
  title,
  value,
  subtitle,
  href,
  icon: Icon,
  iconBgColor,
  growth,
  trendHint = "vs last month",
}: {
  title: string;
  value: string;
  subtitle: string;
  href: string;
  icon: LucideIcon;
  iconBgColor: string;
  growth?: string | null;
  trendHint?: string;
}) {
  const kind = hasTrend(growth) && growth ? trendKind(growth) : null;
  return (
    <Link href={href} className="block h-full">
      <div className="group flex h-full min-w-0 flex-col rounded-2xl border border-gray-200/90 bg-white p-5 shadow-sm transition-shadow duration-200 hover:shadow-md">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-medium text-gray-500">{title}</p>
            <p className="text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
              {value}
            </p>
          </div>
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-black/[0.04]"
            style={{ backgroundColor: iconBgColor }}
          >
            <Icon className="h-5 w-5 text-gray-800 opacity-90" strokeWidth={2} />
          </div>
        </div>
        <div className="mt-4 flex items-end justify-between gap-2 border-t border-gray-100 pt-4">
          <p className="text-xs text-gray-500">{subtitle}</p>
          {hasTrend(growth) && kind ? (
            <div className="text-right">
              <p
                className={cn(
                  "flex items-center justify-end gap-1 text-sm font-semibold tabular-nums",
                  kind === "positive" && "text-emerald-600",
                  kind === "negative" && "text-red-600",
                  kind === "neutral" && "text-gray-400",
                )}
              >
                {growth}
                {kind === "positive" ? (
                  <TrendingUp className="h-4 w-4 shrink-0" />
                ) : kind === "negative" ? (
                  <TrendingDown className="h-4 w-4 shrink-0" />
                ) : (
                  <Minus className="h-4 w-4 shrink-0" />
                )}
              </p>
              <p className="text-[10px] text-gray-400">{trendHint}</p>
            </div>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

function Panel({
  title,
  href,
  action,
  children,
  className,
}: {
  title: string;
  href?: string;
  action?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex h-full flex-col rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm",
        className,
      )}
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight text-gray-900">{title}</h2>
        {href && action ? (
          <Link href={href} className="text-xs font-medium text-primary hover:underline">
            {action}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export default function IndividualHomeDashboard({
  workspaceId,
  firstName,
  data,
  card,
  cards = [],
  rangeLabel = "All",
  dateFilter,
  onRefresh,
}: IndividualHomeDashboardProps) {
  const router = useRouter();
  const publicOrigin = usePublicSiteOrigin();
  const { statusMap } = useLeadStatuses(workspaceId);
  const { data: creditBalance } = useSWR(
    ["workspace-credits", workspaceId],
    () => apiClient.getWorkspaceCreditBalance(workspaceId),
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [mobileDone, setMobileDone] = useState(false);
  const [completedIds, setCompletedIds] = useState<string[]>([]);
  const cardList = cards.length ? cards : card ? [card] : [];
  const [activeCardIndex, setActiveCardIndex] = useState(() =>
    Math.max(0, cardList.findIndex((row) => card?.id && row.id === card.id)),
  );
  const touchStartX = useRef<number | null>(null);
  const [carouselPaused, setCarouselPaused] = useState(false);

  useEffect(() => {
    try {
      setMobileDone(window.sessionStorage.getItem(mobileStepKey(workspaceId)) === "1");
    } catch {
      setMobileDone(false);
    }
  }, [workspaceId]);

  const w = (suffix: string) => workspacePath(workspaceId, suffix);
  const greeting = firstName.trim() || "there";
  const cardCount = cardList.length;
  const activeIndex = cardCount ? Math.min(activeCardIndex, cardCount - 1) : 0;
  const activeCard = cardList[activeIndex] || null;
  const shareUrl = activeCard
    ? getEffectiveShareUrl({
        cardId: activeCard.id,
        publicSlug: activeCard.public_slug,
        workspaceId,
        publicOrigin,
      })
    : "";

  function showCard(index: number) {
    if (!cardCount) return;
    setActiveCardIndex((index + cardCount) % cardCount);
  }
  const appStoreUrl = IOS_APP_STORE_URL || ANDROID_PLAY_STORE_URL;
  const followUps = data.followUpItems.filter((item) => !completedIds.includes(item.id));
  const accountDone = true;
  const cardDone = Boolean(card);
  const contactsDone = data.contacts > 0;
  const followUpDone = Number(data.followUps?.all || 0) > 0;
  const completedCount = [accountDone, cardDone, mobileDone, contactsDone, followUpDone].filter(
    Boolean,
  ).length;
  const showSetup = completedCount < 5;

  const steps: Array<{
    key: string;
    title: string;
    done: boolean;
    href?: string;
    external?: boolean;
  }> = [
    { key: "account", title: "Create your account", done: accountDone },
    {
      key: "card",
      title: "Design your business card",
      done: cardDone,
      href: w("/business-card"),
    },
    {
      key: "mobile",
      title: "Download the mobile app",
      done: mobileDone,
      href: appStoreUrl,
      external: true,
    },
    {
      key: "contacts",
      title: "Add your first contacts",
      done: contactsDone,
      href: w("/leads"),
    },
    {
      key: "followup",
      title: "Set a follow-up reminder",
      done: followUpDone,
      href: w("/follow-ups"),
    },
  ];

  function markMobileDone() {
    setMobileDone(true);
    try {
      window.sessionStorage.setItem(mobileStepKey(workspaceId), "1");
    } catch {
      // ignore
    }
  }

  async function completeFollowUp(item: IndividualFollowUp) {
    setCompletedIds((current) => [...current, item.id]);
    try {
      await updateIndividualFollowUp(workspaceId, item.id, { status: "completed" });
      onRefresh();
    } catch {
      setCompletedIds((current) => current.filter((id) => id !== item.id));
      toast.error("Couldn’t mark that follow-up complete.");
    }
  }

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[20px] font-semibold text-[rgb(17,24,39)]">
          <span aria-hidden>👋</span> Welcome back, {greeting}. Here&apos;s how your network is growing.
        </h1>
        {dateFilter}
      </div>

      <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatTile
          title="Contacts"
          value={data.contacts.toLocaleString()}
          subtitle={rangeLabel}
          trendHint="vs previous period"
          growth={data.trends.contacts}
          href={w("/leads")}
          icon={UserCheck}
          iconBgColor="rgba(63, 150, 255, 0.1)"
        />
        <StatTile
          title="Meetings"
          value={String(data.meetings)}
          subtitle={rangeLabel}
          trendHint="vs previous period"
          growth={data.trends.meetings}
          href={w("/demo-bookings")}
          icon={Calendar}
          iconBgColor="rgba(158, 19, 230, 0.1)"
        />
        <StatTile
          title="Follow-ups"
          value={String(data.openFollowUps)}
          subtitle="Waiting on you"
          growth={data.trends.followUps}
          href={w("/follow-ups")}
          icon={ListTodo}
          iconBgColor="rgba(246, 119, 59, 0.12)"
        />
        <StatTile
          title="Event expenses"
          value={formatMoney(data.spend, data.currency)}
          subtitle={rangeLabel}
          growth={data.trends.spend}
          trendHint="vs previous period"
          href={w("/expenses")}
          icon={Wallet}
          iconBgColor="rgba(0, 195, 80, 0.1)"
        />
        <StatTile
          title="Credits left"
          value={formatCreditCount(creditBalance?.balance)}
          subtitle="Buy more credits →"
          href={w("/settings/plans")}
          icon={Zap}
          iconBgColor="rgba(17, 24, 39, 0.06)"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <Panel
          title="Recent contacts"
          href={w("/leads")}
          action="View all →"
          className="xl:col-span-3"
        >
          {data.recent.length ? (
            // On xl the list is taken out of flow so the card panel sets the row height;
            // contacts fill that height and scroll past it.
            <div className="relative min-h-0 flex-1">
              <ul className="flex flex-col divide-y divide-gray-100 xl:absolute xl:inset-0 xl:overflow-y-auto xl:overscroll-contain">
              {data.recent.map((contact) => {
                const pill = statusPillClass(contact.status, statusMap);
                const role = contactRole(contact);
                return (
                  <li key={contact.id}>
                    <Link
                      href={w(`/leads/${contact.id}`)}
                      className="flex items-center gap-3 py-3 hover:bg-gray-50"
                    >
                      <UserAvatar
                        name={contact.name}
                        email={contact.email}
                        toneSeed={`${contact.name}|${contact.email}`}
                        size="lg"
                        className="shrink-0"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-gray-900">
                          {contact.name}
                        </span>
                        {role ? (
                          <span className="block truncate text-xs text-gray-500">{role}</span>
                        ) : null}
                      </span>
                      <span className="hidden min-w-0 flex-1 truncate text-sm text-gray-600 sm:block">
                        {contact.eventName || "—"}
                      </span>
                      <span className="hidden shrink-0 text-xs text-gray-500 md:block">
                        {formatAgo(contact.capturedAt) || "—"}
                      </span>
                      {contact.status ? (
                        <span className={pill.className} style={pill.style}>
                          {statusLabel(contact.status, statusMap)}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
              </ul>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-gray-500">
                No contacts yet. Scan a card or badge to add your first one.
              </p>
              <Link
                href={w("/leads")}
                className="inline-flex items-center rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
              >
                Add contact
              </Link>
            </div>
          )}
        </Panel>

        <Panel
          title={cardCount > 1 ? "Your business cards" : "Your Digital Business Card"}
          href={
            activeCard?.id
              ? w(`/business-card/editor?card=${encodeURIComponent(activeCard.id)}`)
              : w("/business-card")
          }
          action="Edit"
          className="xl:col-span-2"
        >
          {activeCard ? (
            <div className="flex min-h-0 flex-1 flex-col gap-4">
              <div
                role="region"
                aria-roledescription="carousel"
                aria-label="Your business cards"
                tabIndex={cardCount > 1 ? 0 : undefined}
                onKeyDown={(event) => {
                  if (cardCount < 2) return;
                  if (event.key === "ArrowLeft") showCard(activeIndex - 1);
                  if (event.key === "ArrowRight") showCard(activeIndex + 1);
                }}
                onMouseEnter={() => setCarouselPaused(true)}
                onMouseLeave={() => setCarouselPaused(false)}
                onFocus={() => setCarouselPaused(true)}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setCarouselPaused(false);
                  }
                }}
                onTouchStart={(event) => {
                  setCarouselPaused(true);
                  touchStartX.current = event.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(event) => {
                  setCarouselPaused(false);
                  const startX = touchStartX.current;
                  touchStartX.current = null;
                  const endX = event.changedTouches[0]?.clientX;
                  if (startX == null || endX == null || cardCount < 2) return;
                  const delta = endX - startX;
                  if (Math.abs(delta) > 40) showCard(activeIndex + (delta < 0 ? 1 : -1));
                }}
                className="relative overflow-hidden rounded-xl border border-gray-100 bg-gray-50 outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <div
                  className="flex transition-transform duration-500 ease-out motion-reduce:transition-none"
                  style={{ transform: `translateX(-${activeIndex * 100}%)` }}
                >
                  {cardList.map((saved, index) => {
                    const form: BusinessCard = {
                      ...saved,
                      avatar_url:
                        avatarPhotoSrcForDisplay(saved.card_avatar_url) ||
                        saved.avatar_url ||
                        undefined,
                    };
                    const isActive = index === activeIndex;
                    return (
                      <div
                        key={saved.id || index}
                        role="group"
                        aria-roledescription="slide"
                        aria-label={`${index + 1} of ${cardCount}: ${cardLabel(saved)}`}
                        aria-hidden={!isActive}
                        // React 18 has no `inert` prop; keeps off-screen slides out of tab order.
                        ref={(node) => {
                          node?.toggleAttribute("inert", !isActive);
                        }}
                        className={cn(
                          "max-h-[21rem] w-full shrink-0 overflow-y-auto overscroll-contain px-3 pt-3",
                          cardCount > 1 ? "pb-14" : "pb-3",
                        )}
                      >
                        <BusinessCardPreview
                          id={String(saved.id || `home-card-${index}`)}
                          form={form}
                          template={resolveBusinessCardTemplate(saved.layout_id) || undefined}
                          colors={saved.colors || DEFAULT_COLORS}
                          bannerImageUrl={saved.banner_image_url || undefined}
                          contentAlignment={saved.content_alignment}
                          canvasOnly
                          requireCardActions
                        />
                      </div>
                    );
                  })}
                </div>
                {cardCount > 1 ? (
                  <>
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-gray-50 via-gray-50/80 to-transparent" />
                    <div className="absolute inset-x-0 bottom-3 flex justify-center">
                      <div className="flex items-center gap-1 rounded-full border border-gray-200/80 bg-white/95 p-1 shadow-sm backdrop-blur">
                        <button
                          type="button"
                          aria-label="Previous card"
                          onClick={() => showCard(activeIndex - 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-gray-600 transition hover:bg-gray-100 hover:text-gray-950"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <span className="max-w-[9rem] truncate px-1 text-xs font-medium text-gray-700">
                          {cardLabel(activeCard)}
                        </span>
                        <div className="flex items-center gap-1 px-1">
                          {cardList.map((saved, index) => {
                            const isActive = index === activeIndex;
                            return (
                              <button
                                key={saved.id || index}
                                type="button"
                                aria-label={`Show ${cardLabel(saved)}`}
                                aria-current={isActive}
                                onClick={() => showCard(index)}
                                className={cn(
                                  "relative h-1.5 overflow-hidden rounded-full transition-all duration-300",
                                  isActive ? "w-6 bg-primary/25" : "w-1.5 bg-gray-300 hover:bg-gray-400",
                                )}
                              >
                                {isActive ? (
                                  // The fill doubles as the autoplay timer: advancing on
                                  // animation end keeps the bar and the slide change in sync.
                                  <span
                                    key={activeIndex}
                                    className="home-card-autoplay-progress absolute inset-0 rounded-full bg-primary"
                                    style={{
                                      animationPlayState:
                                        carouselPaused || shareOpen ? "paused" : "running",
                                    }}
                                    onAnimationEnd={() => showCard(activeIndex + 1)}
                                  />
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          aria-label="Next card"
                          onClick={() => showCard(activeIndex + 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-gray-600 transition hover:bg-gray-100 hover:text-gray-950"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>

              <div className="mt-auto flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  className="flex-1"
                  disabled={!shareUrl}
                  onClick={() => setShareOpen(true)}
                >
                  <Share2 className="h-4 w-4" />
                  Share My Card
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  disabled={!shareUrl}
                  onClick={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}
                >
                  <Smartphone className="h-4 w-4" />
                  Preview on Mobile
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-start gap-3">
              <p className="text-sm text-gray-500">
                Design a card so people can save your details at the event.
              </p>
              <Button type="button" onClick={() => router.push(w("/business-card"))}>
                Design your card
              </Button>
            </div>
          )}
        </Panel>
      </div>

      <div
        className={cn(
          "grid items-start gap-6",
          showSetup ? "xl:grid-cols-3" : "xl:grid-cols-2",
        )}
      >
        <Panel title="Your Follow-ups" href={w("/follow-ups")} action="View all →">
          {followUps.length ? (
            <ul className="flex flex-col divide-y divide-gray-100">
              {followUps.map((item) => {
                const title = item.notes.trim()
                  ? item.notes.trim().split("\n")[0]
                  : `Follow up with ${item.contact_name}`;
                const detail = [item.job_title, item.company].filter(Boolean).join(", ");
                return (
                  <li key={item.id} className="flex items-start gap-3 py-3">
                    <button
                      type="button"
                      aria-label={`Mark follow-up with ${item.contact_name} complete`}
                      onClick={() => void completeFollowUp(item)}
                      className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-gray-300 bg-white text-transparent hover:border-gray-400"
                    />
                    <Link href={w(`/leads/${item.contact_id}`)} className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-gray-900">
                        {title}
                      </span>
                      {detail ? (
                        <span className="block truncate text-xs text-gray-500">{detail}</span>
                      ) : null}
                    </Link>
                    <span
                      className={cn(
                        "shrink-0 text-xs font-medium",
                        dueLabel(item.next_follow_up_at) === "Today"
                          ? "text-gray-900"
                          : "text-gray-500",
                      )}
                    >
                      {dueLabel(item.next_follow_up_at)}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">No open follow-ups.</p>
          )}
        </Panel>

        <Panel title="Upcoming Meetings" href={w("/demo-bookings")} action="View all →">
          {data.upcoming.length ? (
            <ul className="flex flex-col divide-y divide-gray-100">
              {data.upcoming.map((meeting) => {
                const date = meetingDate(meeting.start);
                return (
                  <li key={meeting.id}>
                    <Link
                      href={w(`/demo-bookings/${meeting.id}`)}
                      className="flex items-center gap-3 py-3 hover:bg-gray-50"
                    >
                      <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-gray-200 bg-gray-50 text-gray-700">
                        <span className="text-[10px] font-semibold uppercase leading-none">
                          {date?.month || "—"}
                        </span>
                        <span className="mt-0.5 text-sm font-semibold leading-none">
                          {date?.day || ""}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-gray-900">
                          {meeting.title}
                        </span>
                        <span className="block truncate text-xs text-gray-500">
                          {[meeting.person, meetingWhen(meeting.start, meeting.end)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {meeting.mode ? (
                        <span className="hidden shrink-0 rounded-full border border-gray-200 bg-white px-2 py-0.5 text-xs font-medium text-gray-600 sm:inline">
                          {meeting.mode}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">No upcoming meetings.</p>
          )}
        </Panel>

        {showSetup ? (
          <section className="flex h-full flex-col rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold tracking-tight text-gray-900">
                Getting Started
              </h2>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-gray-500">
                  {completedCount} of 5 completed
                </span>
                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-100">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${(completedCount / 5) * 100}%` }}
                  />
                </div>
              </div>
            </div>
            <ul className="divide-y divide-gray-100">
              {steps.map((step) => {
                const row = (
                  <>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
                          step.done
                            ? "bg-emerald-100 text-emerald-600"
                            : "border border-gray-300 bg-white",
                        )}
                      >
                        {step.done ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                      </span>
                      <span
                        className={cn(
                          "truncate text-sm",
                          step.done ? "text-gray-400 line-through" : "font-medium text-gray-900",
                        )}
                      >
                        {step.title}
                      </span>
                    </span>
                  </>
                );
                if (step.done || !step.href) {
                  return (
                    <li key={step.key} className="py-2.5">
                      {row}
                    </li>
                  );
                }
                if (step.external) {
                  return (
                    <li key={step.key}>
                      <a
                        href={step.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={markMobileDone}
                        className="block py-2.5 hover:bg-gray-50"
                      >
                        {row}
                      </a>
                    </li>
                  );
                }
                return (
                  <li key={step.key}>
                    <Link href={step.href} className="block py-2.5 hover:bg-gray-50">
                      {row}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-sm">
                <Lightbulb className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-gray-900">Pro tip</p>
                <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
                  Add notes after every conversation. You&apos;ll remember more and close faster.
                </p>
              </div>
            </div>
          </section>
        ) : null}
      </div>

      <IndividualCardShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        shareUrl={shareUrl}
        enabled={Boolean(shareUrl)}
      />
    </div>
  );
}
