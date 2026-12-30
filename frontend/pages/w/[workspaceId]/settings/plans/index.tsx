import { useEffect, useRef, useState, type ReactElement } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import { ArrowDownLeft, ArrowUpRight, Check, CreditCard, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import SettingsLayout from "@/components/settings/settings-layout";
import { SettingsEntityPageHeader } from "@/components/settings/settings-entity-ui";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import {
  CREDIT_COSTS,
  CREDIT_PACKS,
  INCLUDED,
  SALES_EMAIL,
  WELCOME_CREDITS,
  formatUsd,
  isEnterprise,
  ledgerLabel,
  pricePerProspect,
  prospectsFor,
  type CreditPack,
} from "@/lib/pricingPlans";

type LedgerEntry = {
  id: string;
  direction: "credit" | "debit";
  source: string;
  credits: string;
  created_at: string;
};

const card = "rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card";

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatCredits(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function BalanceCard({ balance, enterprise }: { balance: number; enterprise: boolean }) {
  const low = balance < 30;
  return (
    <div className={cn(card, "grid gap-6 p-6 md:grid-cols-[1.3fr_1fr]")}>
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.06em] text-gray-400">Credits left</p>
        <p className="mt-2 text-4xl font-semibold tracking-tight text-gray-900 tabular-nums dark:text-foreground">
          {formatCredits(balance)}
        </p>
        <p className={cn("mt-1 text-sm", low ? "text-amber-700 dark:text-amber-300" : "text-gray-500")}>
          {low
            ? "Running low. The agents pause when credits run out."
            : `Enough for about ${prospectsFor(balance).toLocaleString("en-US")} more prospects.`}
        </p>
      </div>
      <div className="border-t border-gray-100 pt-5 md:border-l md:border-t-0 md:pl-6 md:pt-0 dark:border-border">
        <p className="text-sm font-semibold text-gray-900 dark:text-foreground">
          {enterprise ? "Enterprise" : "Pay as you go"}
        </p>
        <p className="mt-1 text-sm text-gray-500">
          {enterprise
            ? "Custom volume on your contract."
            : "No subscription. Buy credits when you need them; they never expire."}
        </p>
        <ul className="mt-3 space-y-1.5">
          {INCLUDED.slice(0, 3).map((item) => (
            <li key={item} className="flex items-start gap-2 text-[13px] text-gray-600 dark:text-muted-foreground">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function PackCard({
  pack,
  canBuy,
  buying,
  onBuy,
}: {
  pack: CreditPack;
  canBuy: boolean;
  buying: boolean;
  onBuy: () => void;
}) {
  return (
    <div
      className={cn(
        card,
        "relative flex flex-col p-5",
        pack.popular && "border-primary ring-1 ring-primary dark:border-primary",
      )}
    >
      {pack.popular ? (
        <span className="absolute -top-2.5 left-5 rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
          Most chosen
        </span>
      ) : null}
      <p className="text-2xl font-semibold tracking-tight text-gray-900 tabular-nums dark:text-foreground">
        {formatCredits(pack.credits)}
      </p>
      <p className="text-sm text-gray-500">credits</p>
      <p className="mt-4 text-sm text-gray-700 dark:text-muted-foreground">
        About {prospectsFor(pack.credits).toLocaleString("en-US")} prospects
      </p>
      <p className="text-xs text-gray-400">{pricePerProspect(pack)}</p>
      <div className="mt-5 flex items-end justify-between gap-3">
        <p className="text-xl font-semibold text-gray-900 dark:text-foreground">{formatUsd(pack.priceUsd)}</p>
        <Button
          size="sm"
          variant={pack.popular ? "default" : "outline"}
          disabled={!canBuy || buying}
          onClick={onBuy}
        >
          {buying ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : "Buy"}
        </Button>
      </div>
    </div>
  );
}

function ActivityList({ entries }: { entries: LedgerEntry[] }) {
  if (!entries.length) {
    return <p className="px-5 py-6 text-sm text-gray-500">No credit activity yet.</p>;
  }
  return (
    <ul className="divide-y divide-gray-100 dark:divide-border">
      {entries.map((e) => {
        const credit = e.direction === "credit";
        return (
          <li key={e.id} className="flex items-center gap-3 px-5 py-3">
            <span
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                credit ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40" : "bg-gray-100 text-gray-500 dark:bg-muted",
              )}
            >
              {credit ? <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden /> : <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-foreground">{ledgerLabel(e.source)}</span>
            <span className="text-xs text-gray-400">{formatWhen(e.created_at)}</span>
            <span
              className={cn(
                "w-16 text-right text-sm font-medium tabular-nums",
                credit ? "text-emerald-700 dark:text-emerald-300" : "text-gray-700 dark:text-muted-foreground",
              )}
            >
              {credit ? "+" : "−"}
              {formatCredits(num(e.credits))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default function PlansPage() {
  const router = useRouter();
  const rawWs = router.query.workspaceId;
  const pathWorkspaceId = typeof rawWs === "string" ? rawWs : Array.isArray(rawWs) ? rawWs[0] : undefined;
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId: string | undefined = pathWorkspaceId || userData?.active_workspace?.id;

  const { data: billing, error: billingError, mutate: mutateBilling } = useSWR(
    workspaceId ? ["workspace-billing", workspaceId] : null,
    () => apiClient.getWorkspaceBilling(workspaceId),
  );
  const { data: balanceData, error: balanceError, mutate: mutateBalance } = useSWR(
    workspaceId ? ["credit-balance", workspaceId] : null,
    () => apiClient.getWorkspaceCreditBalance(workspaceId),
  );
  const { data: ledger, mutate: mutateLedger } = useSWR(
    workspaceId ? ["credit-ledger", workspaceId] : null,
    () => apiClient.getWorkspaceCreditLedger(workspaceId, { limit: 8 }),
  );

  // Wait for both billing and the balance (and the workspace id itself) so the
  // page never flashes "0 credits · running low · view only" while loading.
  const isLoading = (!billing && !billingError) || (balanceData === undefined && !balanceError);
  const canManageBilling = Boolean(billing?.can_manage_billing);
  const enterprise = isEnterprise(billing);
  const balance = num(balanceData?.balance ?? billing?.credits?.balance);
  const [buyingKey, setBuyingKey] = useState("");
  const [portalLoading, setPortalLoading] = useState(false);
  const confirmedSession = useRef("");

  // Back from Stripe Checkout: confirm the pack so the credits land at once.
  useEffect(() => {
    if (!workspaceId || !router.isReady) return;
    const sessionId = typeof router.query.session_id === "string" ? router.query.session_id : "";
    if (router.query.checkout !== "credit_pack_success" || !sessionId) return;
    if (confirmedSession.current === sessionId) return;
    confirmedSession.current = sessionId;
    (async () => {
      try {
        const res = await apiClient.confirmWorkspaceCreditPackCheckout(workspaceId, { session_id: sessionId });
        const credits = num(res?.credits);
        toast.success(credits > 0 ? `Added ${formatCredits(credits)} credits.` : "Purchase confirmed.");
        await Promise.all([mutateBilling(), mutateBalance(), mutateLedger()]);
      } catch (err: any) {
        toast.error(err?.message || "Could not confirm the purchase.");
      } finally {
        const query = { ...router.query };
        delete query.checkout;
        delete query.session_id;
        void router.replace({ pathname: router.pathname, query }, undefined, { shallow: true });
      }
    })();
  }, [workspaceId, router.isReady, router.query.checkout, router.query.session_id]);

  async function buy(pack: CreditPack) {
    if (!workspaceId) return;
    if (!canManageBilling) {
      toast.error("Only workspace admins can buy credits.");
      return;
    }
    setBuyingKey(pack.lookupKey);
    try {
      const res = await apiClient.createWorkspaceCreditPackCheckout(workspaceId, {
        lookup_key: pack.lookupKey,
        return_path: `/w/${workspaceId}/settings/plans`,
      });
      if (res?.granted) {
        // Test mode: credits are added at once, no checkout.
        toast.success(`Added ${formatCredits(num(res.credits))} credits.`);
        await Promise.all([mutateBilling(), mutateBalance(), mutateLedger()]);
        return;
      }
      if (res?.checkout_url) {
        window.location.href = res.checkout_url;
        return;
      }
      toast.error(res?.error || "Could not start checkout.");
    } catch (err: any) {
      toast.error(err?.message || "Could not start checkout.");
    } finally {
      setBuyingKey("");
    }
  }

  async function openPortal() {
    if (!workspaceId) return;
    setPortalLoading(true);
    try {
      const res = await apiClient.createWorkspaceBillingPortal(workspaceId);
      if (res?.portal_url) {
        window.location.href = res.portal_url;
        return;
      }
      toast.error("Could not open payment settings.");
    } catch (err: any) {
      toast.error(err?.message || "Could not open payment settings.");
    } finally {
      setPortalLoading(false);
    }
  }

  return (
    <SettingsLayout activeSection="/settings/plans">
      <div className="mx-auto w-full max-w-5xl px-8 py-8">
        <SettingsEntityPageHeader
          title="Plan & credits"
          subtitle="Pay as you go. You only pay for what the agents do."
          action={
            canManageBilling && billing?.stripe_customer_id ? (
              <Button variant="outline" size="sm" onClick={openPortal} disabled={portalLoading}>
                <CreditCard className="mr-1.5 h-4 w-4" aria-hidden />
                Payment & receipts
              </Button>
            ) : null
          }
          canManage={isLoading || canManageBilling}
        />

        {isLoading ? (
          <SectionLoader className="py-16" />
        ) : (
          <div className="space-y-10">
            <BalanceCard balance={balance} enterprise={enterprise} />

            <section>
              <div className="mb-4">
                <h2 className="text-base font-semibold text-gray-900 dark:text-foreground">Buy credits</h2>
                <p className="mt-0.5 text-sm text-gray-500">
                  One-time packs. Credits are added straight away and never expire.
                  {!canManageBilling ? " Ask a workspace admin to buy more." : ""}
                </p>
                {billing?.test_payments ? (
                  <p className="mt-2 inline-flex rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    Test mode: Buy adds the credits instantly. No payment is taken.
                  </p>
                ) : null}
              </div>
              <div className="grid gap-4 pt-1 sm:grid-cols-2 lg:grid-cols-4">
                {CREDIT_PACKS.map((pack) => (
                  <PackCard
                    key={pack.lookupKey}
                    pack={pack}
                    canBuy={canManageBilling}
                    buying={buyingKey === pack.lookupKey}
                    onBuy={() => void buy(pack)}
                  />
                ))}
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
              <section className={cn(card, "overflow-hidden")}>
                <div className="border-b border-gray-100 px-5 py-4 dark:border-border">
                  <h2 className="text-base font-semibold text-gray-900 dark:text-foreground">What uses credits</h2>
                  <p className="mt-0.5 text-sm text-gray-500">
                    About 6 credits per prospect, found, researched and written to. Sending and follow-ups are free.
                  </p>
                </div>
                <table className="w-full text-sm">
                  <tbody>
                    {CREDIT_COSTS.map((row) => (
                      <tr key={row.action} className="border-b border-gray-100 last:border-0 dark:border-border">
                        <td className="px-5 py-3">
                          <p className="font-medium text-gray-900 dark:text-foreground">{row.action}</p>
                          <p className="text-xs text-gray-500">{row.detail}</p>
                        </td>
                        <td className="w-24 px-5 py-3 text-right tabular-nums text-gray-700 dark:text-muted-foreground">
                          {row.credits} {row.credits === 1 ? "credit" : "credits"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className={cn(card, "overflow-hidden")}>
                <div className="border-b border-gray-100 px-5 py-4 dark:border-border">
                  <h2 className="text-base font-semibold text-gray-900 dark:text-foreground">Recent activity</h2>
                  <p className="mt-0.5 text-sm text-gray-500">Credits in and out of this workspace.</p>
                </div>
                <ActivityList entries={(ledger?.results as LedgerEntry[]) || []} />
              </section>
            </div>

            <section className={cn(card, "flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between")}>
              <div>
                <h2 className="text-base font-semibold text-gray-900 dark:text-foreground">Everything is included</h2>
                <ul className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                  {INCLUDED.map((item) => (
                    <li key={item} className="flex items-start gap-2 text-[13px] text-gray-600 dark:text-muted-foreground">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden />
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-gray-500">
                  New workspaces start with {WELCOME_CREDITS} free credits. Need a custom volume or invoicing?
                </p>
              </div>
              <Button variant="outline" asChild>
                <a href={`mailto:${SALES_EMAIL}?subject=thalir%20Outbound%20Enterprise`}>Talk to us</a>
              </Button>
            </section>
          </div>
        )}
      </div>
    </SettingsLayout>
  );
}

PlansPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
