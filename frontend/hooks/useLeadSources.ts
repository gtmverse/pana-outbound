import { useMemo } from "react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";

export interface LeadSourceOption {
  label: string;
  value: string;
}

export const DEFAULT_LEAD_SOURCES: LeadSourceOption[] = [
  { label: "Demo Booking", value: "demo_booking" },
  { label: "Google Meet", value: "google_meet" },
  { label: "Manual Entry", value: "manual" },
  { label: "Form", value: "form" },
  { label: "QR Scan", value: "qr" },
  { label: "Badge", value: "ocr" },
  { label: "Business Card", value: "business_card" },
  { label: "CSV Import", value: "csv" },
  { label: "Calendly", value: "calendly" },
  { label: "CRM Sync", value: "crm" },
  { label: "HubSpot", value: "hubspot" },
  { label: "Salesforce", value: "salesforce" },
  { label: "Pipedrive", value: "pipedrive" },
  { label: "Zoho CRM", value: "zoho-crm" },
  { label: "Attio", value: "attio" },
  { label: "Microsoft Dynamics 365", value: "microsoft-dynamics-365" },
  { label: "Pre-Event Signal", value: "pre_event_signal" },
  { label: "Knowlarity Call", value: "knowlarity" },
];

export function useLeadSources() {
  const { data, error, isLoading, mutate } = useSWR<LeadSourceOption[]>(
    "/v1/lead-sources/",
    () => apiClient.get("/v1/lead-sources/"),
    {
      revalidateOnFocus: false,
      dedupingInterval: 60000,
      shouldRetryOnError: false,
    },
  );

  const sources: LeadSourceOption[] = useMemo(() => {
    const list = Array.isArray(data)
      ? data
      : Array.isArray((data as any)?.results)
        ? (data as any).results
        : null;
    if (list && list.length > 0) {
      return list;
    }
    return DEFAULT_LEAD_SOURCES;
  }, [data]);

  const sourceMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sources) {
      map.set(s.value, s.label);
    }
    return map;
  }, [sources]);

  return {
    sources,
    sourceMap,
    isLoading,
    error,
    mutate,
  };
}
