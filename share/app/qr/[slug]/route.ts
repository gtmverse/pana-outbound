import { NextResponse } from "next/server";

import { getApiBaseUrl } from "@/lib/api";
import { getVisitorForwardHeaders } from "@/lib/api.server";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(_req: Request, context: RouteContext) {
  const { slug } = await context.params;
  const apiBase = getApiBaseUrl();
  const url = `${apiBase}/public/qr/${encodeURIComponent(slug)}/scan/`;

  try {
    const res = await fetch(url, {
      cache: "no-store",
      headers: getVisitorForwardHeaders(_req),
    });
    if (res.status === 404) {
      return NextResponse.redirect(new URL("/404", _req.url));
    }
    if (res.status === 410) {
      return NextResponse.redirect(new URL("/expired", _req.url));
    }
    if (!res.ok) {
      return NextResponse.json({ error: "Scan failed" }, { status: 502 });
    }
    const data = (await res.json()) as {
      action: string;
      url?: string;
      slug?: string;
    };
    if (data.action === "gate" && data.slug) {
      return NextResponse.redirect(new URL(`/qr/${data.slug}/gate`, _req.url));
    }
    if (data.action === "redirect" && data.url) {
      return NextResponse.redirect(data.url);
    }
    return NextResponse.redirect(new URL("/404", _req.url));
  } catch {
    return NextResponse.json({ error: "API unreachable" }, { status: 502 });
  }
}
