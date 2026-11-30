// @ts-nocheck
import Link from "next/link";
import {
  ResponsiveContainer,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";
import type { ModuleReportBreakdownItem } from "@/components/reports/lib/module-report-types";
import { reportChartColor } from "@/components/reports/lib/report-colors";
import {
  ModuleReportChartEmpty,
} from "@/components/reports/module-report-chart-card";

const tooltipStyle = {
  backgroundColor: "#fff",
  borderRadius: "8px",
  border: "1px solid #e5e7eb",
  fontSize: "12px",
};

interface ReportDonutChartProps {
  data: ModuleReportBreakdownItem[];
  dataKey?: string;
  onSegmentClick?: (item: ModuleReportBreakdownItem) => void;
  valueLabel?: string;
  formatValue?: (value: number) => string;
}

export function ReportDonutChart({
  data,
  dataKey = "count",
  onSegmentClick,
  valueLabel = "Count",
  formatValue,
}: ReportDonutChartProps) {
  const chartData = data.map((d, i) => ({
    name: d.label,
    value: d.count,
    key: d.key,
    fill: reportChartColor(i),
  }));

  if (!chartData.length) {
    return <ModuleReportChartEmpty />;
  }

  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={chartData}
            cx="50%"
            cy="50%"
            innerRadius={52}
            outerRadius={78}
            paddingAngle={3}
            dataKey="value"
            nameKey="name"
            className={onSegmentClick ? "cursor-pointer" : undefined}
            onClick={(_, index) => {
              if (onSegmentClick && data[index]) onSegmentClick(data[index]);
            }}
          >
            {chartData.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.fill} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: number) => [
              formatValue ? formatValue(value) : value,
              valueLabel,
            ]}
          />
          <Legend
            formatter={(value) => (
              <span style={{ fontSize: "11px", color: "#6B7280" }}>{value}</span>
            )}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

interface ReportBarChartProps {
  data: ModuleReportBreakdownItem[];
  onBarClick?: (item: ModuleReportBreakdownItem) => void;
  valueLabel?: string;
  allowDecimals?: boolean;
  formatValue?: (value: number) => string;
}

interface ReportHorizontalBarChartProps {
  data: ModuleReportBreakdownItem[];
  onBarClick?: (item: ModuleReportBreakdownItem) => void;
  valueLabel?: string;
  formatValue?: (value: number) => string;
  height?: number;
}

export function ReportHorizontalBarChart({
  data,
  onBarClick,
  valueLabel = "Count",
  formatValue,
  height = 180,
}: ReportHorizontalBarChartProps) {
  const chartData = data.map((d, i) => ({
    name: d.label,
    count: d.count,
    key: d.key,
    fill: reportChartColor(i),
  }));

  if (!chartData.length) {
    return <ModuleReportChartEmpty />;
  }

  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          layout="vertical"
          data={chartData}
          margin={{ top: 8, right: 24, left: 0, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
          <XAxis
            type="number"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6B7280" }}
            allowDecimals={false}
            tickFormatter={
              formatValue ? (v) => formatValue(Number(v)) : undefined
            }
          />
          <YAxis
            type="category"
            dataKey="name"
            width={140}
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#374151" }}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: number) => [
              formatValue ? formatValue(value) : value,
              valueLabel,
            ]}
          />
          <Bar
            dataKey="count"
            radius={[0, 4, 4, 0]}
            name={valueLabel}
            barSize={36}
            className={onBarClick ? "cursor-pointer" : undefined}
            onClick={(bar) => {
              const idx = chartData.findIndex((d) => d.name === bar?.name);
              if (onBarClick && idx >= 0) onBarClick(data[idx]);
            }}
          >
            {chartData.map((entry, index) => (
              <Cell key={`hbar-${index}`} fill={entry.fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ReportBarChart({
  data,
  onBarClick,
  valueLabel = "Count",
  allowDecimals = false,
  formatValue,
}: ReportBarChartProps) {
  const chartData = data.map((d, i) => ({
    name: d.label,
    count: d.count,
    key: d.key,
    fill: reportChartColor(i),
  }));

  if (!chartData.length) {
    return <ModuleReportChartEmpty />;
  }

  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="name"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6B7280" }}
          />
          <YAxis
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6B7280" }}
            allowDecimals={allowDecimals}
            tickFormatter={
              formatValue ? (v) => formatValue(Number(v)) : undefined
            }
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: number) => [
              formatValue ? formatValue(value) : value,
              valueLabel,
            ]}
          />
          <Bar
            dataKey="count"
            radius={[4, 4, 0, 0]}
            name={valueLabel}
            className={onBarClick ? "cursor-pointer" : undefined}
            onClick={(bar) => {
              const idx = chartData.findIndex((d) => d.name === bar?.name);
              if (onBarClick && idx >= 0) onBarClick(data[idx]);
            }}
          >
            {chartData.map((entry, index) => (
              <Cell key={`bar-${index}`} fill={entry.fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

interface ReportTimeSeriesChartProps {
  data: { label?: string; name?: string; count: number }[];
  color?: string;
  valueLabel?: string;
  allowDecimals?: boolean;
  formatValue?: (value: number) => string;
}

export function ReportTimeSeriesChart({
  data,
  color = "#8061FF",
  valueLabel = "Count",
  allowDecimals = false,
  formatValue,
}: ReportTimeSeriesChartProps) {
  const chartData = data.map((d) => ({
    name: d.label || d.name || "",
    count: d.count,
  }));

  if (!chartData.length) {
    return <ModuleReportChartEmpty />;
  }

  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="name"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6B7280" }}
          />
          <YAxis
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6B7280" }}
            allowDecimals={allowDecimals}
            tickFormatter={
              formatValue ? (v) => formatValue(Number(v)) : undefined
            }
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: number) => [
              formatValue ? formatValue(value) : value,
              valueLabel,
            ]}
          />
          <Bar
            dataKey="count"
            fill={color}
            radius={[4, 4, 0, 0]}
            name={valueLabel}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

interface ReportDrillLinkProps {
  href: string;
  label?: string;
}

export function ReportDrillLink({
  href,
  label = "View in list →",
}: ReportDrillLinkProps) {
  return (
    <Link
      href={href}
      className="text-xs font-medium text-[#8061FF] hover:underline"
    >
      {label}
    </Link>
  );
}
