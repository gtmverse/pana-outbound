"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import {
  EmbeddedCheckout,
  EmbeddedCheckoutProvider,
} from "@stripe/react-stripe-js";
import { X } from "lucide-react";

type Props = {
  open: boolean;
  publishableKey: string;
  clientSecret: string;
  planName?: string;
  onClose: () => void;
};

const stripePromiseCache = new Map<string, Promise<Stripe | null>>();

function stripePromiseFor(publishableKey: string) {
  const key = (publishableKey || "").trim();
  if (!key) return Promise.resolve(null);
  let promise = stripePromiseCache.get(key);
  if (!promise) {
    promise = loadStripe(key);
    stripePromiseCache.set(key, promise);
  }
  return promise;
}

export default function EmbeddedCheckoutModal({
  open,
  publishableKey,
  clientSecret,
  planName,
  onClose,
}: Props) {
  const [stripeReady, setStripeReady] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !publishableKey) {
      setStripeReady(false);
      return;
    }
    let cancelled = false;
    void stripePromiseFor(publishableKey).then((stripe) => {
      if (!cancelled) setStripeReady(Boolean(stripe));
    });
    return () => {
      cancelled = true;
    };
  }, [open, publishableKey]);

  const fetchClientSecret = useCallback(async () => clientSecret, [clientSecret]);

  const options = useMemo(
    () => ({ fetchClientSecret }),
    [fetchClientSecret],
  );

  if (!open || !clientSecret || !publishableKey) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Checkout"
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label="Close checkout"
        onClick={onClose}
      />
      <div className="relative z-[1] flex max-h-[min(92vh,900px)] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[20px] bg-white shadow-[0_20px_60px_rgba(0,0,0,0.18)] sm:rounded-[20px]">
        <div className="flex shrink-0 items-center justify-between border-b border-[#00000012] px-4 py-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-black/45">
              Secure checkout
            </p>
            <p className="text-[14px] font-semibold text-black/80">
              {planName ? `Subscribe to ${planName}` : "Complete payment"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-black/50 transition hover:bg-black/5 hover:text-black"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-3 sm:py-3">
          {stripeReady ? (
            <EmbeddedCheckoutProvider
              stripe={stripePromiseFor(publishableKey)}
              options={options}
            >
              <EmbeddedCheckout />
            </EmbeddedCheckoutProvider>
          ) : (
            <div className="flex h-48 items-center justify-center text-[13px] text-black/50">
              Loading checkout…
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
