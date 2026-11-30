// @ts-nocheck
import type { ReactNode } from "react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
} from "recharts";
import { cn } from "@/lib/utils";
import type { QRSparklinePoint } from "@/lib/qrCodesService";

export function QrSparkline({
  data,
  stroke = "#6366f1",
  fillId,
}: {
  data: QRSparklinePoint[];
  stroke?: string;
  fillId: string;
}) {
  const hasActivity = data.some((d) => d.count > 0);
  if (!hasActivity) {
    return (
      <div className="flex h-10 w-full items-end gap-0.5 opacity-30">
        {data.map((_, i) => (
          <div key={i} className="h-1 flex-1 rounded-full bg-gray-200" />
        ))}
      </div>
    );
  }

  return (
    <div className="h-10 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.3} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="count"
            stroke={stroke}
            strokeWidth={1.5}
            fill={`url(#${fillId})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function QrMetricTile({
  label,
  value,
  sparkline,
  className,
}: {
  label: string;
  value: ReactNode;
  sparkline?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[88px] items-stretch justify-between gap-3 rounded-xl border border-gray-200/90 bg-white px-4 py-3",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col justify-center">
        <p className="text-2xl font-bold tabular-nums leading-none tracking-tight text-gray-900">
          {value}
        </p>
        <p className="mt-1.5 text-xs font-medium text-gray-500">{label}</p>
      </div>
      {sparkline ? (
        <div className="w-[88px] shrink-0 self-center">{sparkline}</div>
      ) : null}
    </div>
  );
}

export function QrReportMetricTile({
  label,
  value,
  sub,
  accent = "#6366f1",
  sparkline,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  accent?: string;
  sparkline?: ReactNode;
}) {
  return (
    <div className="flex min-h-[100px] flex-col justify-between rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-2xl font-bold tabular-nums tracking-tight text-gray-900">
            {value}
          </p>
          <p className="mt-1 text-xs font-medium text-gray-500">{label}</p>
          {sub ? <p className="mt-0.5 text-[11px] text-gray-400">{sub}</p> : null}
        </div>
        {sparkline ? <div className="w-20 shrink-0">{sparkline}</div> : null}
      </div>
      <div
        className="mt-3 h-0.5 w-8 rounded-full"
        style={{ background: accent }}
        aria-hidden
      />
    </div>
  );
}
