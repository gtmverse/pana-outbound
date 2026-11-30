// @ts-nocheck
"use client";

import useSWR from "swr";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import apiClient from "@/lib/apiClient";
import { formatCurrencyCodeLabel } from "@/lib/currencyDisplay";

interface CurrencySelectProps {
  workspaceId: string;
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  className?: string;
}

export default function CurrencySelect({
  workspaceId,
  value,
  onChange,
  disabled = false,
  className,
}: CurrencySelectProps) {
  const { data: currencies, isLoading } = useSWR(
    workspaceId ? `workspace-currencies-${workspaceId}` : null,
    () => apiClient.getWorkspaceCurrencies(workspaceId),
  );

  const list = Array.isArray(currencies) ? currencies : [];
  const listCodes =
    list.length > 0
      ? list.map((c) => c.code?.toUpperCase()).filter(Boolean)
      : [];
  const selected = (value || listCodes[0] || "USD").toUpperCase();
  const selectedNotEnabled =
    listCodes.length > 0 && !listCodes.includes(selected);
  const codes =
    listCodes.length > 0
      ? selectedNotEnabled
        ? [selected, ...listCodes]
        : listCodes
      : [selected || "USD"];

  return (
    <Select
      value={selected}
      onValueChange={onChange}
      disabled={disabled || isLoading}
    >
      <SelectTrigger
        className={
          selectedNotEnabled
            ? `${className || ""} border-amber-300 ring-1 ring-amber-200`.trim()
            : className
        }
      >
        <SelectValue placeholder={isLoading ? "…" : "Currency"} />
      </SelectTrigger>
      <SelectContent>
        {codes.map((code) => {
          const row = list.find((c) => c.code?.toUpperCase() === code);
          const notEnabled = listCodes.length > 0 && !listCodes.includes(code);
          const label = notEnabled
            ? `${code} — not in workspace`
            : row
              ? `${code} — ${row.name || formatCurrencyCodeLabel(code)}`
              : formatCurrencyCodeLabel(code) || code;
          return (
            <SelectItem key={code} value={code}>
              {label}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
