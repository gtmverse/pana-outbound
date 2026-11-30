"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";

import { getApiBaseUrl } from "@/lib/api";

export default function QrGatePage() {
  const params = useParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const [email, setEmail] = useState("");
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!slug) return;
    const apiBase = getApiBaseUrl();
    fetch(`${apiBase}/public/qr/${encodeURIComponent(slug)}/`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.label) setLabel(data.label);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [slug]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) {
      setError("Email is required");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const apiBase = getApiBaseUrl();
      const res = await fetch(
        `${apiBase}/public/qr/${encodeURIComponent(slug)}/gate/`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim() }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Something went wrong");
        setSubmitting(false);
        return;
      }
      if (data.action === "redirect" && data.url) {
        window.location.href = data.url;
        return;
      }
      setError("Unable to continue");
    } catch {
      setError("Network error");
    }
    setSubmitting(false);
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <p className="text-sm text-gray-500">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-gray-900">
          {label || "Continue"}
        </h1>
        <p className="mt-2 text-sm text-gray-500">
          Enter your email to access this content.
        </p>
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900"
          />
          {error ? (
            <p className="text-sm text-red-600">{error}</p>
          ) : null}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60"
          >
            {submitting ? "Please wait…" : "Continue"}
          </button>
        </form>
      </div>
    </div>
  );
}
