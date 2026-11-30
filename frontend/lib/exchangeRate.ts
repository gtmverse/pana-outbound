import apiClient from "./apiClient";

export type ExchangeRateResult = {
  rate: number | null;
  source: string | null;
  manualRequired: boolean;
  date?: string;
};

export async function fetchExchangeRate(
  workspaceId: string,
  from: string,
  to: string,
): Promise<ExchangeRateResult> {
  const fromCode = (from || "").trim().toUpperCase();
  const toCode = (to || "").trim().toUpperCase();

  if (!fromCode || !toCode) {
    return { rate: null, source: null, manualRequired: true };
  }

  if (fromCode === toCode) {
    return { rate: 1, source: "same_currency", manualRequired: false };
  }

  try {
    const data = await apiClient.get(
      `/v1/${workspaceId}/expenses/exchange-rate/?from=${fromCode}&to=${toCode}`,
    );
    return {
      rate: data?.rate != null ? parseFloat(String(data.rate)) : null,
      source: data?.source ?? null,
      manualRequired: Boolean(data?.manual_required),
      date: data?.date,
    };
  } catch {
    return { rate: null, source: null, manualRequired: true };
  }
}

export function computeBaseAmount(
  amount: number | string | null | undefined,
  rate: number | null | undefined,
): number | null {
  const n = Number(amount);
  const r = Number(rate);
  if (!Number.isFinite(n) || !Number.isFinite(r)) return null;
  return Math.round(n * r * 100) / 100;
}
