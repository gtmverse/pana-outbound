import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import apiClient from "@/lib/apiClient";

type Analytics = {
  total: number;
  today: number;
  last7: number;
  last30: number;
  trackGps: boolean;
  days: { date: string; count: number }[];
  locations: { latitude: number; longitude: number; count: number }[];
  recent: { createdAt: string; latitude: number | null; longitude: number | null }[];
};

function formatDay(value: string) {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-gray-900">{value}</p>
    </div>
  );
}

export function IndividualQrAnalytics({
  workspaceId,
  slug,
  hosted,
}: {
  workspaceId: string;
  slug: string;
  hosted: boolean;
}) {
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!hosted || !slug) {
      setData(null);
      setError("");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    apiClient
      .get(`/v1/users/workspaces/${workspaceId}/individual-qr/${slug}/analytics/`)
      .then((result: Analytics) => {
        if (!cancelled) setData(result);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err?.message || "Could not load analytics");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, slug, hosted]);

  if (!hosted) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <div className="max-w-md text-center">
          <p className="text-sm font-medium text-gray-900">Scans are counted on hosted codes</p>
          <p className="mt-1 text-sm text-gray-500">
            Dynamic codes open a page, so each visit is recorded. A static code stores the data inside the image, so it cannot report a scan.
          </p>
        </div>
      </div>
    );
  }

  if (!slug) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <p className="text-sm text-gray-500">Save this code to start counting scans.</p>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm text-gray-500">Loading analytics…</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <p className="text-sm text-gray-500">{error}</p>
      </div>
    );
  }

  if (!data) return null;

  const chart = data.days.map((day) => ({
    ...day,
    label: formatDay(day.date),
  }));

  return (
    <div className="h-full overflow-y-auto bg-gray-50 px-6 py-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Total scans" value={data.total} />
          <Metric label="Today" value={data.today} />
          <Metric label="Last 7 days" value={data.last7} />
          <Metric label="Last 30 days" value={data.last30} />
        </div>

        <section className="rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="text-sm font-medium text-gray-900">Scans over the last 30 days</h2>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#f3f4f6" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#6b7280" }} interval={4} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} width={28} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: "#f9fafb" }}
                  contentStyle={{ borderRadius: 8, borderColor: "#e5e7eb", fontSize: 12 }}
                />
                <Bar dataKey="count" name="Scans" fill="#111827" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border border-gray-200 bg-white">
            <div className="border-b border-gray-100 px-4 py-3">
              <h2 className="text-sm font-medium text-gray-900">Locations</h2>
              <p className="mt-0.5 text-xs text-gray-500">
                {data.trackGps
                  ? "Recorded when a scan shares a location."
                  : "Turn on Track GPS location to store where a scan happens."}
              </p>
            </div>
            {data.locations.length === 0 ? (
              <p className="px-4 py-8 text-sm text-gray-500">No locations yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {data.locations.map((place) => (
                  <li key={`${place.latitude}-${place.longitude}`} className="flex items-center justify-between px-4 py-3 text-sm">
                    <span className="text-gray-900">
                      {place.latitude.toFixed(4)}, {place.longitude.toFixed(4)}
                    </span>
                    <span className="text-gray-500">{place.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border border-gray-200 bg-white">
            <div className="border-b border-gray-100 px-4 py-3">
              <h2 className="text-sm font-medium text-gray-900">Recent scans</h2>
            </div>
            {data.recent.length === 0 ? (
              <p className="px-4 py-8 text-sm text-gray-500">No scans yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {data.recent.map((scan, index) => (
                  <li key={`${scan.createdAt}-${index}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span className="text-gray-900">{formatWhen(scan.createdAt)}</span>
                    <span className="truncate text-gray-500">
                      {scan.latitude != null && scan.longitude != null
                        ? `${scan.latitude.toFixed(3)}, ${scan.longitude.toFixed(3)}`
                        : "Location unavailable"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
