import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ActivityPoint, NamedCount } from "@/lib/individualAnalytics";

export const CHART_COLORS = ["#f97316", "#0ea5e9", "#8b5cf6", "#10b981", "#f59e0b", "#64748b"];

function ChartTooltip({
  active,
  payload,
  label,
  money,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
  money?: boolean;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-md">
      {label ? <p className="mb-1 font-medium text-gray-900">{label}</p> : null}
      {payload.map((item) => (
        <p key={item.name} className="text-gray-600">
          <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: item.color }} />
          {item.name}: {money ? Number(item.value || 0).toLocaleString() : item.value}
        </p>
      ))}
    </div>
  );
}

export function ChartCard({
  title,
  subtitle,
  icon: Icon,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section className="flex h-full min-h-[280px] flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start gap-3">
        {Icon ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </span>
        ) : null}
        <div>
          <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p> : null}
        </div>
      </div>
      <div className="min-h-[220px] flex-1">{children}</div>
    </section>
  );
}

function EmptyChart({
  label,
  actionHref,
  actionLabel,
}: {
  label: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="flex h-[220px] flex-col items-center justify-center gap-3 rounded-lg bg-gray-50 px-4 text-center text-sm text-gray-500">
      <p>{label}</p>
      {actionHref && actionLabel ? (
        <a
          href={actionHref}
          className="inline-flex items-center rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
        >
          {actionLabel}
        </a>
      ) : null}
    </div>
  );
}

const ACTIVITY_LEGEND = [
  { name: "Card views", color: "#8b5cf6" },
  { name: "QR scans", color: "#0ea5e9" },
  { name: "Contacts", color: "#f97316" },
];

export function ActivityAreaChart({
  data,
  shareHref,
}: {
  data: ActivityPoint[];
  shareHref?: string;
}) {
  const hasAny = data.some((row) => row.contacts || row.views || row.scans);
  if (!hasAny) {
    return (
      <EmptyChart
        label="No activity yet. Share your card and views will show up here."
        actionHref={shareHref}
        actionLabel={shareHref ? "Share my card" : undefined}
      />
    );
  }
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-3">
        {ACTIVITY_LEGEND.map((item) => (
          <span key={item.name} className="flex items-center gap-1.5 text-xs text-gray-500">
            <span className="h-2 w-2 rounded-full" style={{ background: item.color }} />
            {item.name}
          </span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={196}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#f1f5f9" vertical={false} />
        <XAxis
          dataKey="day"
          tick={{ fontSize: 11, fill: "#64748b" }}
          axisLine={false}
          tickLine={false}
          interval={data.length > 10 ? "preserveStartEnd" : 0}
          minTickGap={16}
        />
        <YAxis allowDecimals={false} width={28} tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
        <Tooltip content={<ChartTooltip />} />
        <Area type="monotone" dataKey="views" name="Card views" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.12} strokeWidth={2} />
        <Area type="monotone" dataKey="scans" name="QR scans" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.12} strokeWidth={2} />
        <Area type="monotone" dataKey="contacts" name="Contacts" stroke="#f97316" fill="#f97316" fillOpacity={0.16} strokeWidth={2} />
      </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const VIEW_BLUE = "#2563eb";
const CONTACT_PURPLE = "#9333ea";

export function DashboardActivityChart({
  data,
  shareHref,
}: {
  data: ActivityPoint[];
  shareHref?: string;
}) {
  const hasAny = data.some((row) => row.contacts || row.views || row.scans);
  if (!hasAny) {
    return (
      <EmptyChart
        label="No activity yet. Share your card and views will show up here."
        actionHref={shareHref}
        actionLabel={shareHref ? "Share my card" : undefined}
      />
    );
  }
  const maxVal = Math.max(1, ...data.flatMap((row) => [row.views, row.contacts]));
  return (
    <ResponsiveContainer width="100%" height={320}>
      <ComposedChart data={data} margin={{ top: 12, right: 12, left: -8, bottom: 8 }}>
        <defs>
          <linearGradient id="individualViewsFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={VIEW_BLUE} stopOpacity={0.18} />
            <stop offset="100%" stopColor={VIEW_BLUE} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
        <XAxis
          dataKey="day"
          tick={{ fontSize: 11, fill: "#6b7280" }}
          tickLine={false}
          axisLine={{ stroke: "#e5e7eb" }}
          interval="preserveStartEnd"
          minTickGap={28}
        />
        <YAxis
          tick={{ fontSize: 11, fill: "#6b7280" }}
          tickLine={false}
          axisLine={false}
          allowDecimals={false}
          width={36}
          domain={[0, Math.ceil(maxVal * 1.08)]}
        />
        <Tooltip content={<ChartTooltip />} />
        <Area type="monotone" dataKey="views" stroke="none" fill="url(#individualViewsFill)" name="Card views" />
        <Line type="monotone" dataKey="views" name="Card views" stroke={VIEW_BLUE} strokeWidth={2.25} dot={false} activeDot={{ r: 5, strokeWidth: 0 }} />
        <Line type="monotone" dataKey="contacts" name="Contacts" stroke={CONTACT_PURPLE} strokeWidth={2.25} dot={false} activeDot={{ r: 5, strokeWidth: 0 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function NamedBarChart({
  data,
  empty,
  color = "#f97316",
  horizontal = false,
  valueLabel = "Total",
}: {
  data: NamedCount[];
  empty: string;
  color?: string;
  horizontal?: boolean;
  valueLabel?: string;
}) {
  if (!data.some((row) => row.value > 0)) return <EmptyChart label={empty} />;
  if (horizontal) {
    return (
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} layout="vertical" margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="#f1f5f9" horizontal={false} />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={108} tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
          <Tooltip content={<ChartTooltip />} />
          <Bar dataKey="value" name={valueLabel} fill={color} radius={[0, 6, 6, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#f1f5f9" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} interval={0} />
        <YAxis allowDecimals={false} width={36} tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
        <Tooltip content={<ChartTooltip />} />
        <Bar dataKey="value" name={valueLabel} fill={color} radius={[6, 6, 0, 0]} maxBarSize={42} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function NamedDonut({ data, empty }: { data: NamedCount[]; empty: string }) {
  if (!data.length) return <EmptyChart label={empty} />;
  return (
    <div className="flex h-[220px] items-center gap-4">
      <div className="h-[200px] w-[200px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={80} paddingAngle={2}>
              {data.map((entry, index) => (
                <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">
        {data.map((entry, index) => (
          <li key={entry.name} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2 text-gray-600">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: CHART_COLORS[index % CHART_COLORS.length] }}
              />
              <span className="truncate">{entry.name}</span>
            </span>
            <span className="font-semibold tabular-nums text-gray-900">{entry.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
