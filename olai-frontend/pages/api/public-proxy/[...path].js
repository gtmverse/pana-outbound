/**
 * Same-origin proxy for unauthenticated /api/public/ routes.
 * Public card and QR pages call this so a browser on another host
 * does not depend on cross-origin API access.
 */

function apiBase() {
  return (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api").replace(
    /\/$/,
    "",
  );
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    return res.status(204).end();
  }
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ detail: "Method not allowed." });
  }

  const parts = req.query.path;
  const joined = Array.isArray(parts) ? parts.join("/") : String(parts || "");
  const path = joined.endsWith("/") ? joined : `${joined}/`;
  if (!path.startsWith("public/")) {
    return res.status(404).json({ detail: "Not found." });
  }

  const search =
    req.url && req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  const target = `${apiBase()}/${path}${search}`;
  const headers = { Accept: "application/json" };
  const contentType = req.headers["content-type"];
  if (contentType) headers["Content-Type"] = contentType;

  const init = { method: req.method, headers };
  if (req.method === "POST") {
    init.body =
      typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});
  }

  try {
    const response = await fetch(target, init);
    const body = await response.text();
    const type = response.headers.get("content-type");
    if (type) res.setHeader("Content-Type", type);
    return res.status(response.status).send(body);
  } catch {
    return res.status(502).json({ detail: "Could not reach the API." });
  }
}
