import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { resolveNextAuthUrl } from "./nextAuthUrl";

// Get API URL and ensure it doesn't have trailing slash
const getApiUrl = () => {
  const url = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
  return url.endsWith("/") ? url.slice(0, -1) : url;
};

const API_URL = getApiUrl();

/** Serialize refresh calls so rotation does not blacklist parallel requests. */
let refreshInFlight = null;

function getAccessTokenExpiry(accessToken) {
  if (!accessToken) {
    return Date.now() + 2 * 60 * 60 * 1000;
  }
  try {
    const segment = accessToken.split(".")[1];
    if (!segment) {
      return Date.now() + 2 * 60 * 60 * 1000;
    }
    const payload = JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    );
    if (payload?.exp) {
      return payload.exp * 1000;
    }
  } catch {
    // fall through to default lifetime
  }
  return Date.now() + 2 * 60 * 60 * 1000;
}

/**
 * Refresh access token using refresh token
 */
async function refreshAccessToken(token) {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      if (!token.refreshToken) {
        throw new Error("No refresh token available");
      }

      const refreshUrl = `${API_URL}/auth/token/refresh/`;

      const response = await fetch(refreshUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          refresh: token.refreshToken,
        }),
      });

      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        const text = await response.text();
        console.error("Token refresh returned non-JSON:", text.substring(0, 500));
        console.error("Response status:", response.status);
        console.error("Response URL:", response.url);

        if (response.status >= 500) {
          console.error(
            "Backend server error during token refresh. Will retry later.",
          );
          return token;
        }

        throw new Error(
          `Invalid response from token refresh endpoint (Status: ${response.status})`,
        );
      }

      if (!response.ok) {
        let errorData = {};
        try {
          errorData = await response.json();
        } catch {
          const text = await response.text().catch(() => "");
          console.error(
            "Token refresh error (non-JSON):",
            text.substring(0, 200),
          );
        }
        console.error("Token refresh failed:", errorData);

        if (response.status >= 500) {
          console.error(
            "Backend server error during token refresh. Will retry later.",
          );
          return token;
        }

        // A failed refresh must not kill a session whose access token is still valid.
        // Logout only once that access token has actually expired.
        const accessStillValid =
          token.accessToken &&
          token.accessTokenExpires &&
          Date.now() < Number(token.accessTokenExpires) - 30 * 1000;
        if (accessStillValid) {
          console.error(
            "Token refresh failed; keeping the current access token until it expires.",
          );
          return token;
        }

        // Blacklisted, expired, or otherwise invalid refresh — do not keep retrying.
        // With rotation disabled this should only happen after true logout / 90d expiry.
        return {
          ...token,
          accessToken: undefined,
          refreshToken: undefined,
          error: "RefreshAccessTokenError",
        };
      }

      const refreshedTokens = await response.json();

      return {
        ...token,
        accessToken: refreshedTokens.access,
        refreshToken: refreshedTokens.refresh || token.refreshToken,
        accessTokenExpires: getAccessTokenExpiry(refreshedTokens.access),
        error: undefined,
      };
    } catch (error) {
      console.error("Error refreshing access token", error);
      // Network / transient errors should not force logout.
      return token;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Secure session cookies on HTTPS. Use NEXTAUTH_URL *or* Vercel (always HTTPS publicly)
 * so cookie naming matches middleware even when NEXTAUTH_URL is missing in some runtimes.
 */
const useSecureCookies =
  process.env.NEXTAUTH_FORCE_INSECURE_COOKIE === "true"
    ? false
    : process.env.NODE_ENV === "production" &&
      ((process.env.NEXTAUTH_URL || "").startsWith("https://") ||
        process.env.VERCEL === "1");

const HANDOFF_APP = "events";

function userFromAuthPayload(data) {
  return {
    id: data.user.id,
    email: data.user.email,
    name:
      data.user.name ||
      `${data.user.first_name || ""} ${data.user.last_name || ""}`.trim(),
    first_name: data.user.first_name,
    last_name: data.user.last_name,
    company: data.user.company,
    is_signup_completed: Boolean(data.user.is_signup_completed),
    workspace_onboarding_exempt: Boolean(
      data.user.workspace_onboarding_exempt,
    ),
    accessToken: data.access,
    refreshToken: data.refresh,
    accessTokenExpires: getAccessTokenExpiry(data.access),
  };
}

const providers = [
  CredentialsProvider({
    name: "Credentials",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
      handoff_code: { label: "Handoff code", type: "text" },
    },
    async authorize(credentials) {
      const handoffCode = (credentials?.handoff_code || "").trim();
      if (handoffCode) {
        try {
          const response = await fetch(`${API_URL}/auth/handoff/redeem/`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: handoffCode, app: HANDOFF_APP }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            throw new Error(
              data.error || data.detail || "This sign-in link is invalid or has expired.",
            );
          }
          return userFromAuthPayload(data);
        } catch (error) {
          console.error("[NextAuth] Handoff error:", error);
          throw error;
        }
      }

      if (!credentials?.email || !credentials?.password) {
        return null;
      }

      try {
        const loginUrl = `${API_URL}/auth/login/`;

        const response = await fetch(loginUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: credentials.email,
            password: credentials.password,
            product: HANDOFF_APP,
          }),
        }).catch((error) => {
          console.error("[NextAuth] Fetch error:", error);
          throw new Error(`Failed to connect to backend: ${error.message}`);
        });

        if (!response.ok) {
          let errorData = {};
          const contentType = response.headers.get("content-type");
          if (contentType && contentType.includes("application/json")) {
            errorData = await response.json().catch(() => ({}));
          } else {
            const text = await response.text().catch(() => "");
            console.error("Login error (non-JSON):", text.substring(0, 200));
          }

          if (
            errorData.code === "ACCOUNT_ON_EVENTS" ||
            errorData.code === "ACCOUNT_ON_OLAI" ||
            errorData.code === "REQUEST_ACCESS"
          ) {
            throw new Error(
              JSON.stringify({
                code: errorData.code,
                name: errorData.name || "",
                workspace_name: errorData.workspace_name || "",
              }),
            );
          }

          const errorMessage =
            errorData.error ||
            errorData.detail ||
            errorData.message ||
            (errorData.errors && typeof errorData.errors === "object"
              ? JSON.stringify(errorData.errors)
              : null) ||
            `Login failed (${response.status})`;

          console.error("[NextAuth] Login failed:", errorMessage);
          console.error("[NextAuth] Full error data:", errorData);

          throw new Error(errorMessage);
        }

        const contentType = response.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) {
          const text = await response.text();
          console.error("Login response is not JSON:", text.substring(0, 200));
          throw new Error("Invalid response from login endpoint");
        }

        const data = await response.json();
        return userFromAuthPayload(data);
      } catch (error) {
        console.error("Auth error:", error);
        throw error;
      }
    },
  }),
];

if (
  process.env.NEXT_PUBLIC_SHOW_GOOGLE_AUTH === "true" &&
  process.env.GOOGLE_CLIENT_ID &&
  process.env.GOOGLE_CLIENT_SECRET
) {
  providers.push(
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: {
        params: {
          prompt: "consent",
          access_type: "offline",
          response_type: "code",
        },
      },
    }),
  );
}

/** @type {import("next-auth").NextAuthOptions} */
export const authOptions = {
  providers,
  // Use the request Host / X-Forwarded-Host so OAuth redirect_uri matches the
  // domain the user is on (e.g. events.pana.space vs legacy mathiverse host).
  trustHost: true,
  callbacks: {
    async jwt({ token, user, account }) {
      if (account && user) {
        if (account.provider === "credentials") {
          token.sub = String(user.id);
          token.email = user.email;
          token.name = user.name;
          token.accessToken = user.accessToken;
          token.refreshToken = user.refreshToken;
          token.accessTokenExpires = user.accessTokenExpires;
          token.user = {
            id: user.id,
            email: user.email,
            name: user.name,
            first_name: user.first_name,
            last_name: user.last_name,
            company: user.company,
            is_signup_completed: user.is_signup_completed,
            workspace_onboarding_exempt: Boolean(
              user.workspace_onboarding_exempt,
            ),
          };
          token.error = undefined;
          return token;
        }

        if (account.provider === "google") {
          try {
            const response = await fetch(`${API_URL}/auth/google/`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                access_token: account.access_token,
                id_token: account.id_token,
                product: HANDOFF_APP,
              }),
            });

            if (response.ok) {
              const data = await response.json();

              token.sub = String(data.user.id);
              token.email = data.user.email;
              token.name = data.user.name;
              token.accessToken = data.access;
              token.refreshToken = data.refresh;
              token.accessTokenExpires = getAccessTokenExpiry(data.access);

              token.user = {
                id: data.user.id,
                email: data.user.email,
                name: data.user.name,
                first_name: data.user.first_name,
                last_name: data.user.last_name,
                company: data.user.company,
                is_signup_completed: data.user.is_signup_completed,
                workspace_onboarding_exempt: Boolean(
                  data.user.workspace_onboarding_exempt,
                ),
                image: data.user.metadata?.google_picture || user.image,
              };
              token.error = undefined;
              token.backendAuthError = undefined;
              return token;
            } else {
              let body = {};
              try {
                body = await response.json();
              } catch {
                await response.text().catch(() => {});
              }
              token.backendAuthError = {
                status: response.status,
                code: body.code,
                message: body.error || body.detail,
                workspace_name: body.workspace_name,
                name: body.name,
              };
              token.error =
                response.status === 409 && body.code === "DOMAIN_CLAIMED"
                  ? "DomainClaimBlocked"
                  : "BackendGoogleAuthError";
            }
          } catch (error) {
            token.error = "GoogleAuthException";
          }

          return token;
        }
      }

      // Session is dead — never retry refresh with a blacklisted or missing token.
      if (token.error === "RefreshAccessTokenError") {
        return {
          ...token,
          accessToken: undefined,
          refreshToken: undefined,
          error: "RefreshAccessTokenError",
        };
      }

      if (
        token.accessTokenExpires &&
        Date.now() < token.accessTokenExpires - 5 * 60 * 1000
      ) {
        return token;
      }

      if (token.refreshToken) {
        try {
          return await refreshAccessToken(token);
        } catch (error) {
          return {
            ...token,
            accessToken: undefined,
            refreshToken: undefined,
            error: "RefreshAccessTokenError",
          };
        }
      }

      return {
        ...token,
        accessToken: undefined,
        refreshToken: undefined,
        error: "RefreshAccessTokenError",
      };
    },
    async session({ session, token }) {
      if (token) {
        session.accessToken = token.accessToken;
        session.accessTokenExpires = token.accessTokenExpires;
        session.user = token.user;
        session.error = token.error;
        session.backendAuthError = token.backendAuthError;

        if (token.error === "RefreshAccessTokenError") {
          session.error = "RefreshAccessTokenError";
        }
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 90 * 24 * 60 * 60,
  },
  cookies: {
    sessionToken: {
      name: `next-auth.session-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: useSecureCookies,
      },
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
  debug: process.env.NEXTAUTH_DEBUG === "true",
};

if (process.env.NODE_ENV === "production" && !process.env.NEXTAUTH_URL?.trim()) {
  console.warn(
    `[NextAuth] NEXTAUTH_URL is unset; inferred ${resolveNextAuthUrl()} — set NEXTAUTH_URL on Vercel for stable OAuth.`,
  );
}
