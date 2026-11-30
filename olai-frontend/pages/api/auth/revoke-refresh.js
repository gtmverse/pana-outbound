import { getToken } from "next-auth/jwt";

const getApiUrl = () => {
  const url = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
  return url.endsWith("/") ? url.slice(0, -1) : url;
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) {
    return res.status(500).json({ error: "NEXTAUTH_SECRET is not configured" });
  }

  const token = await getToken({ req, secret });
  if (!token?.refreshToken) {
    return res.status(401).json({ error: "No active session" });
  }

  try {
    const response = await fetch(`${getApiUrl()}/auth/logout/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token.accessToken
          ? { Authorization: `Bearer ${token.accessToken}` }
          : {}),
      },
      body: JSON.stringify({ refresh: token.refreshToken }),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      return res.status(response.status).json(body);
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    return res.status(500).json({ error: "Failed to revoke session" });
  }
}
