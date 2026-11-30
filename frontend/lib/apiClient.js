/**
 * API client with automatic token refresh
 * Handles 401 responses by refreshing tokens and retrying requests
 */

import { isPublicPath } from "./publicPaths";
import { getLastWorkspaceId } from "./lastWorkspace";
import toast from "react-hot-toast";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

function withCheckoutReturnOrigin(data = {}) {
  if (data.return_origin || typeof window === "undefined") return data;
  return { ...data, return_origin: window.location.origin };
}

/** Retry brief API blips during Render deploy handoffs (502/503/504 or network). */
const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504]);
const TRANSIENT_RETRY_DELAYS_MS = [500, 1500, 3000, 5000];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** In-memory session token cache — avoids /api/auth/session on every API call. */
const SESSION_CACHE_TTL_MS = 5 * 60_000;
let sessionCache = {
  accessToken: null,
  fetchedAt: 0,
  inFlight: null,
  /** Serialize forced refreshes so parallel 401s do not stampede NextAuth. */
  refreshInFlight: null,
};

function clearSessionCache() {
  sessionCache = {
    accessToken: null,
    fetchedAt: 0,
    inFlight: null,
    refreshInFlight: null,
  };
}

function isSessionRefreshError(session) {
  return session?.error === "RefreshAccessTokenError";
}

/**
 * Fetch NextAuth session JSON. Returns null on network failure, non-OK response, or parse errors
 * so callers never get an uncaught TypeError from fetch ("Failed to fetch").
 */
async function fetchNextAuthSession(options = {}) {
  if (typeof window === "undefined") return null;
  try {
    const response = await fetch("/api/auth/session", {
      credentials: "same-origin",
      ...options,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

class ApiClient {
  constructor() {
    this.baseURL = API_URL;
    this.refreshPromise = null;
  }

  /**
   * Client-only: send user to login with return URL (skip auth pages to avoid loops).
   */
  redirectUnauthenticatedToLogin() {
    if (typeof window === "undefined") return;
    const path = window.location.pathname;
    if (
      path === "/login" ||
      path === "/signup" ||
      path.startsWith("/api/") ||
      isPublicPath(path)
    ) {
      return;
    }
    window.location.replace("/login");
  }

  clearAccessTokenCache() {
    clearSessionCache();
  }

  /**
   * Redirect to login only when NextAuth reports a dead refresh session.
   * Avoids logging users out on transient network or API errors.
   */
  async redirectIfSessionExpired() {
    if (typeof window === "undefined") return false;
    const session = await fetchNextAuthSession({ cache: "no-store" });
    if (!isSessionRefreshError(session)) {
      return false;
    }
    clearSessionCache();
    this.redirectUnauthenticatedToLogin();
    return true;
  }

  /**
   * Get access token from NextAuth session
   * NextAuth will automatically refresh expired tokens via JWT callback
   */
  async getAccessToken(options = {}) {
    // This will be called from client components
    // In server components, use getServerSession
    if (typeof window === "undefined") {
      return null;
    }

    const forceRefresh = options.forceRefresh === true;
    const now = Date.now();

    if (
      !forceRefresh &&
      sessionCache.accessToken &&
      now - sessionCache.fetchedAt < SESSION_CACHE_TTL_MS
    ) {
      return sessionCache.accessToken;
    }

    if (!forceRefresh && sessionCache.inFlight) {
      return sessionCache.inFlight;
    }

    if (forceRefresh && sessionCache.refreshInFlight) {
      return sessionCache.refreshInFlight;
    }

    const fetchToken = async () => {
      const session = await fetchNextAuthSession(
        forceRefresh ? { cache: "no-store" } : {},
      );
      if (!session) {
        sessionCache.accessToken = null;
        sessionCache.fetchedAt = Date.now();
        return null;
      }

      if (isSessionRefreshError(session)) {
        clearSessionCache();
        return null;
      }

      const token = session?.accessToken || null;
      sessionCache.accessToken = token;
      sessionCache.fetchedAt = Date.now();
      return token;
    };

    if (forceRefresh) {
      sessionCache.refreshInFlight = (async () => {
        try {
          // Wait out a normal session fetch so we do not overlap jwt refreshes.
          if (sessionCache.inFlight) {
            await sessionCache.inFlight;
          }
          return await fetchToken();
        } finally {
          sessionCache.refreshInFlight = null;
        }
      })();
      return sessionCache.refreshInFlight;
    }

    sessionCache.inFlight = (async () => {
      try {
        return await fetchToken();
      } finally {
        sessionCache.inFlight = null;
      }
    })();

    return sessionCache.inFlight;
  }

  /**
   * Refresh access token
   * Note: NextAuth handles token refresh automatically via JWT callback
   * This method is only used as a fallback when we get a 401
   */
  async refreshToken() {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      try {
        // Get current session - NextAuth should have refreshed it automatically
        const session = await fetchNextAuthSession({
          cache: "no-store",
        });

        if (!session) {
          throw new Error("Session unavailable. Please login again.");
        }

        // Check if session has an error (token refresh already failed in NextAuth)
        if (isSessionRefreshError(session)) {
          throw new Error("Session expired. Please login again.");
        }

        // If NextAuth refreshed the token, it should be in the session now
        if (session?.accessToken) {
          sessionCache.accessToken = session.accessToken;
          sessionCache.fetchedAt = Date.now();
          return session.accessToken;
        }

        throw new Error("No access token available");
      } catch (error) {
        console.error("Token refresh error:", error);
        this.refreshPromise = null;

        if (typeof window !== "undefined") {
          await this.redirectIfSessionExpired();
        }
        throw error;
      }
    })();

    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  /**
   * Low-level fetch wrapper — converts browser "Failed to fetch" into a clearer error.
   */
  async _performFetch(fullURL, fetchOptions, headers) {
    try {
      return await fetch(fullURL, {
        ...fetchOptions,
        headers,
      });
    } catch (error) {
      const networkError = new Error(
        error?.message === "Failed to fetch"
          ? "Unable to reach the API. Check that the backend is running and NEXT_PUBLIC_API_URL is correct."
          : error?.message || "Network request failed",
      );
      networkError.cause = error;
      networkError.isNetworkError = true;
      throw networkError;
    }
  }

  /**
   * Retry transient deploy/network failures before surfacing errors to the UI.
   */
  async _fetchWithTransientRetries(fullURL, fetchOptions, headers) {
    const maxAttempts = TRANSIENT_RETRY_DELAYS_MS.length + 1;
    let lastError;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const response = await this._performFetch(fullURL, fetchOptions, headers);
        const method = String(fetchOptions?.method || "GET").toUpperCase();
        // A 500 on a read is usually a backend blip (restart, dropped DB
        // connection); retry it once. Writes are never retried on 500.
        const retryableRead500 =
          response.status === 500 &&
          (method === "GET" || method === "HEAD") &&
          attempt === 0;
        if (
          (TRANSIENT_HTTP_STATUSES.has(response.status) || retryableRead500) &&
          attempt < maxAttempts - 1
        ) {
          await sleep(TRANSIENT_RETRY_DELAYS_MS[attempt]);
          continue;
        }
        return response;
      } catch (error) {
        lastError = error;
        if (error?.isNetworkError && attempt < maxAttempts - 1) {
          await sleep(TRANSIENT_RETRY_DELAYS_MS[attempt]);
          continue;
        }
        throw error;
      }
    }

    throw lastError;
  }

  /**
   * Main fetch method with automatic token refresh on 401
   */
  async fetch(url, options = {}) {
    const { silent401, silent403, silentNetwork, ...fetchOptions } = options;

    // Get access token - NextAuth will auto-refresh if expired
    const accessToken = await this.getAccessToken();

    // If no token, only logout when the session is explicitly expired.
    if (!accessToken && typeof window !== "undefined") {
      if (await this.redirectIfSessionExpired()) {
        if (silent401) return null;
        throw new Error("Session expired. Please login again.");
      }
    }

    if (!accessToken && silent401) {
      return null;
    }

    const headers = {
      ...options.headers,
    };

    // Only add JSON content type if body is not FormData and content-type not already set
    if (
      fetchOptions.body &&
      !(fetchOptions.body instanceof FormData) &&
      !headers["Content-Type"]
    ) {
      headers["Content-Type"] = "application/json";
    }

    if (accessToken) {
      headers["Authorization"] = `Bearer ${accessToken}`;
    }

    // Build URL with query parameters if provided
    let fullURL = `${this.baseURL}${url}`;
    const { params: queryParams, ...requestInit } = fetchOptions;
    if (queryParams) {
      const searchParams = new URLSearchParams();
      Object.entries(queryParams).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") return;
        if (Array.isArray(value)) {
          value.forEach((item) => {
            if (item !== undefined && item !== null && item !== "") {
              searchParams.append(key, String(item));
            }
          });
          return;
        }
        searchParams.append(key, String(value));
      });
      const queryString = searchParams.toString();
      if (queryString) {
        fullURL += (fullURL.includes("?") ? "&" : "?") + queryString;
      }
    }

    let response;
    try {
      response = await this._fetchWithTransientRetries(
        fullURL,
        requestInit,
        headers,
      );
    } catch (error) {
      if (silentNetwork) return null;
      throw error;
    }

    // If 401, try to refresh token and retry once.
    // Only hard-logout when NextAuth reports RefreshAccessTokenError — never
    // when the JWT is unchanged (still-valid access token + unrelated 401, or
    // a transient refresh that returned the previous token).
    if (response.status === 401 && accessToken) {
      try {
        clearSessionCache();
        const refreshedToken = await this.getAccessToken({ forceRefresh: true });

        if (!refreshedToken || refreshedToken === accessToken) {
          if (silent401) return null;
          if (await this.redirectIfSessionExpired()) {
            throw new Error("Session expired. Please login again.");
          }
          throw new Error(
            refreshedToken
              ? "Authentication required"
              : "Session unavailable. Please login again.",
          );
        }

        headers["Authorization"] = `Bearer ${refreshedToken}`;
        try {
          response = await this._fetchWithTransientRetries(
            fullURL,
            requestInit,
            headers,
          );
        } catch (retryError) {
          if (silentNetwork) return null;
          throw retryError;
        }

        if (response.status === 401) {
          if (silent401) return null;
          if (await this.redirectIfSessionExpired()) {
            throw new Error("Session expired. Please login again.");
          }
          throw new Error("Authentication failed after token refresh");
        }
      } catch (error) {
        if (silentNetwork) return null;
        if (
          error?.message === "Session expired. Please login again." ||
          error?.message === "Authentication required" ||
          error?.message === "Authentication failed after token refresh" ||
          error?.message === "Session unavailable. Please login again."
        ) {
          throw error;
        }
        if (await this.redirectIfSessionExpired()) {
          throw new Error("Session expired. Please login again.");
        }
        throw error;
      }
    }

    // No session token (or still 401 after handling above)
    if (response.status === 401) {
      if (silent401) {
        return null;
      }
      if (typeof window !== "undefined") {
        if (await this.redirectIfSessionExpired()) {
          throw new Error("Session expired. Please login again.");
        }
      }
      throw new Error("Authentication required");
    }

    if (!response.ok) {
      const responseText = await response.text().catch(() => "");
      let errorData = {};
      try {
        errorData = responseText ? JSON.parse(responseText) : {};
      } catch {
        errorData = {};
      }

      if (
        response.status === 403 &&
        errorData.code === "WORKSPACE_SCHEDULED_FOR_DELETION" &&
        typeof window !== "undefined"
      ) {
        const date = encodeURIComponent(errorData.deletion_date || "");
        window.location.replace(`/workspace-scheduled-deletion?date=${date}`);
        const scheduledError = new Error(
          errorData.message || "This workspace is scheduled for deletion.",
        );
        scheduledError.details = errorData;
        scheduledError.status = 403;
        scheduledError.code = errorData.code;
        throw scheduledError;
      }

      if (response.status === 403 && !silent403 && typeof window !== "undefined") {
        const forbiddenMessage =
          (typeof errorData.detail === "string" && errorData.detail) ||
          (typeof errorData.error === "string" && errorData.error) ||
          (typeof errorData.message === "string" && errorData.message) ||
          "You don't have permission to perform this action.";
        toast.error(forbiddenMessage, { id: "api-forbidden" });
      }

      // Extract the most relevant error message
      let message = `Request failed (${response.status})`;
      if (!errorData.error && !errorData.detail && responseText) {
        const plain = responseText.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (plain.length > 0 && plain.length < 500) {
          message = plain;
        }
      }

      if (errorData.detail) {
        message = errorData.detail;
      } else if (errorData.error) {
        message = errorData.error;
      } else if (errorData.message) {
        message = errorData.message;
      } else if (
        typeof errorData === "object" &&
        Object.keys(errorData).length > 0
      ) {
        // Handle DRF field-specific errors e.g. { "name": ["This field is required."] }
        const firstKey = Object.keys(errorData)[0];
        const errorVal = errorData[firstKey];

        if (Array.isArray(errorVal)) {
          message = errorVal[0];
        } else if (typeof errorVal === "string") {
          message = errorVal;
        } else {
          message = JSON.stringify(errorData);
        }
      }

      const apiError = new Error(message);
      apiError.details = errorData;
      apiError.status = response.status;
      if (errorData.code) {
        apiError.code = errorData.code;
      }
      throw apiError;
    }

    if (response.status === 204) {
      return null;
    }

    return response.json();
  }

  // HTTP helper methods
  async get(url, options = {}) {
    return this.fetch(url, { ...options, method: "GET" });
  }

  /**
   * GET request that returns response as Blob (for file downloads).
   * Use for PDF, CSV, or other binary responses.
   */
  async getBlob(url, options = {}) {
    const accessToken = await this.getAccessToken();
    if (!accessToken && typeof window !== "undefined") {
      if (await this.redirectIfSessionExpired()) {
        throw new Error("Session expired. Please login again.");
      }
    }
    const headers = { ...options.headers };
    if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
    let fullURL = `${this.baseURL}${url}`;
    if (options.params) {
      const searchParams = new URLSearchParams();
      Object.entries(options.params).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") return;
        if (Array.isArray(value)) {
          value.forEach((item) => {
            if (item !== undefined && item !== null && item !== "") {
              searchParams.append(key, String(item));
            }
          });
          return;
        }
        searchParams.append(key, value);
      });
      const qs = searchParams.toString();
      if (qs) fullURL += (fullURL.includes("?") ? "&" : "?") + qs;
    }
    let response = await fetch(fullURL, { ...options, headers, method: "GET" });
    if (response.status === 401 && accessToken) {
      clearSessionCache();
      const refreshedToken = await this.getAccessToken({ forceRefresh: true });
      if (refreshedToken) {
        headers["Authorization"] = `Bearer ${refreshedToken}`;
        response = await fetch(fullURL, { ...options, headers, method: "GET" });
      }
    }
    if (response.status === 401 && typeof window !== "undefined") {
      if (await this.redirectIfSessionExpired()) {
        throw new Error("Session expired. Please login again.");
      }
      throw new Error("Authentication required");
    }
    if (!response.ok) {
      const text = await response.text();
      let message = "Request failed";
      try {
        const err = JSON.parse(text);
        message = err.detail || err.error || err.message || message;
      } catch (_) {
        if (text) message = text.slice(0, 200);
      }
      throw new Error(message);
    }
    return response.blob();
  }

  /**
   * POST request that returns response as Blob (for CSV export with a body).
   */
  async postBlob(url, data, options = {}) {
    const accessToken = await this.getAccessToken();
    if (!accessToken && typeof window !== "undefined") {
      if (await this.redirectIfSessionExpired()) {
        throw new Error("Session expired. Please login again.");
      }
    }
    const headers = {
      "Content-Type": "application/json",
      ...options.headers,
    };
    if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
    const fullURL = `${this.baseURL}${url}`;
    let response = await fetch(fullURL, {
      ...options,
      headers,
      method: "POST",
      body: JSON.stringify(data ?? {}),
    });
    if (response.status === 401 && accessToken) {
      clearSessionCache();
      const refreshedToken = await this.getAccessToken({ forceRefresh: true });
      if (refreshedToken) {
        headers["Authorization"] = `Bearer ${refreshedToken}`;
        response = await fetch(fullURL, {
          ...options,
          headers,
          method: "POST",
          body: JSON.stringify(data ?? {}),
        });
      }
    }
    if (response.status === 401 && typeof window !== "undefined") {
      if (await this.redirectIfSessionExpired()) {
        throw new Error("Session expired. Please login again.");
      }
      throw new Error("Authentication required");
    }
    if (!response.ok) {
      const text = await response.text();
      let message = "Request failed";
      try {
        const err = JSON.parse(text);
        message = err.detail || err.error || err.message || message;
      } catch (_) {
        if (text) message = text.slice(0, 200);
      }
      throw new Error(message);
    }
    return response.blob();
  }

  async post(url, data, options = {}) {
    return this.fetch(url, {
      ...options,
      method: "POST",
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  }

  /** Like get/post but returns `{ ok, data?, error? }` instead of throwing. */
  async tryGet(url, options = {}) {
    try {
      const data = await this.get(url, options);
      return { ok: true, data };
    } catch (error) {
      return { ok: false, error };
    }
  }

  async tryPost(url, body, options = {}) {
    try {
      const result = await this.post(url, body, options);
      return { ok: true, data: result };
    } catch (error) {
      return { ok: false, error };
    }
  }

  async put(url, data, options = {}) {
    return this.fetch(url, {
      ...options,
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  async patch(url, data, options = {}) {
    return this.fetch(url, {
      ...options,
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async delete(url, options = {}) {
    return this.fetch(url, { ...options, method: "DELETE" });
  }

  // Auth methods
  async signup(data) {
    return this.fetch("/auth/signup/", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async suggestCompany(email) {
    const qs = new URLSearchParams({ email: String(email || "").trim() });
    return this.fetch(`/v1/onboarding/suggest-company/?${qs.toString()}`);
  }

  async signupEligibility(data) {
    return this.fetch("/auth/signup/eligibility/", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async requestDomainAccess(data) {
    return this.fetch("/auth/domain-access/request/", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async domainAccessRespond(data) {
    return this.fetch("/auth/domain-access/respond/", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async login(email, password) {
    // This is handled by NextAuth, but kept for reference
    return this.fetch("/auth/login/", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  }

  async logout() {
    const accessToken = await this.getAccessToken();
    clearSessionCache();
    if (accessToken) {
      try {
        await fetch("/api/auth/revoke-refresh", {
          method: "POST",
          credentials: "same-origin",
        });
      } catch (error) {
        console.error("Logout error:", error);
      }
    }
  }

  async getRefreshToken() {
    return null;
  }

  async requestPasswordReset(email) {
    return this.fetch("/auth/password-reset/request/", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  async confirmPasswordReset(token, newPassword) {
    return this.fetch("/auth/password-reset/confirm/", {
      method: "POST",
      body: JSON.stringify({ token, new_password: newPassword }),
    });
  }

  async requestEmailVerification(email) {
    return this.fetch("/auth/verify-email/request/", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  async getMe(workspaceId) {
    const params = {};
    const preferred =
      workspaceId ??
      (typeof window !== "undefined" ? getLastWorkspaceId() : null);
    if (preferred) {
      params.workspace_id = preferred;
    }
    return this.fetch("/users/", { silent401: true, params });
  }

  async updateProfile(data) {
    return this.fetch("/users/", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async syncPlanSegment(data) {
    return this.fetch("/users/plan-segment/", {
      method: "POST",
      body: JSON.stringify(data || {}),
      silent403: true,
    });
  }

  async getAccountDeletionEligibility() {
    return this.fetch("/users/me/delete/eligibility/");
  }

  async initiateAccountDeletion() {
    return this.fetch("/users/me/delete/initiate/", {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async confirmAccountDeletion({ otpCode, confirmation, refreshToken }) {
    return this.fetch("/users/me/delete/confirm/", {
      method: "POST",
      body: JSON.stringify({
        otp_code: otpCode,
        confirmation,
        refresh: refreshToken || undefined,
      }),
    });
  }

  async cancelAccountDeletion(cancelToken) {
    return this.fetch("/users/me/delete/cancel/", {
      method: "POST",
      body: JSON.stringify({ cancel_token: cancelToken }),
    });
  }

  async transferWorkspaceOwnership(workspaceId, newOwnerUserId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/transfer-ownership/`, {
      method: "POST",
      body: JSON.stringify({ new_owner_user_id: newOwnerUserId }),
    });
  }

  async getWorkspaceDeletionEligibility(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/delete/eligibility/`);
  }

  async confirmWorkspaceDeletion(workspaceId, confirmation) {
    return this.fetch(`/v1/workspaces/${workspaceId}/delete/confirm/`, {
      method: "POST",
      body: JSON.stringify({ confirmation }),
    });
  }

  async getProfilePicturePresignedUrl(
    fileName,
    fileType,
    workspaceId,
    forUserId,
  ) {
    const body = { fileName, fileType };
    if (workspaceId) body.workspaceId = workspaceId;
    if (forUserId) body.forUserId = forUserId;
    return this.fetch("/users/profile-picture/presigned-url/", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async updateCompany(data) {
    return this.fetch("/users/company/", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async getOnboardingData() {
    return this.fetch("/v1/onboarding/");
  }

  /**
   * Get option lists for onboarding/profile (industries, company_sizes, roles).
   * Public endpoint for web and mobile.
   */
  async getOnboardingOptions() {
    return this.fetch("/v1/onboarding/options/");
  }

  // Invitation handling
  async getInviteDetails(token) {
    return this.fetch(`/v1/users/auth/invite/details/?token=${token}`);
  }

  async acceptInvite(token) {
    // Invite pages render their own copy for 403s (email mismatch, seat limit).
    return this.fetch("/v1/users/auth/invite/accept/", {
      method: "POST",
      body: JSON.stringify({ token }),
      silent403: true,
    });
  }

  async signupWithInvite(token, name, password, companyName) {
    const body = { token, name, password };
    if (companyName?.trim()) {
      body.company_name = companyName.trim();
    }
    return this.fetch("/v1/users/auth/invite/signup/", {
      method: "POST",
      body: JSON.stringify(body),
      silent403: true,
    });
  }

  // Workspace Members
  async getWorkspaceMembers(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/members/`);
  }

  async removeWorkspaceMember(workspaceId, membershipId) {
    return this.fetch(
      `/v1/workspaces/${workspaceId}/members/${membershipId}/`,
      {
        method: "DELETE",
      },
    );
  }

  async leaveWorkspace(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/leave/`, {
      method: "POST",
    });
  }

  async updateWorkspaceMember(workspaceId, membershipId, data) {
    return this.fetch(
      `/v1/workspaces/${workspaceId}/members/${membershipId}/`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      },
    );
  }

  async getWorkspaceInvitations(workspaceId, params = {}) {
    const query = new URLSearchParams();
    if (workspaceId) query.set("workspace_id", String(workspaceId));
    if (params.page) query.set("page", String(params.page));
    if (params.page_size) query.set("page_size", String(params.page_size));
    const qs = query.toString() ? `?${query.toString()}` : "";
    return this.fetch(`/v1/workspaces/members/invitations${qs}`);
  }

  async inviteWorkspaceMember(workspaceId, email, role) {
    return this.fetch("/v1/workspaces/members/invite/", {
      method: "POST",
      body: JSON.stringify({ workspace_id: workspaceId, email, role }),
    });
  }

  async resendInvitation(invitationId) {
    return this.fetch(
      `/v1/workspaces/members/invitations/${invitationId}/resend/`,
      {
        method: "POST",
      },
    );
  }

  async deleteInvitation(invitationId) {
    return this.fetch(`/v1/workspaces/members/invitations/${invitationId}/`, {
      method: "DELETE",
    });
  }

  async listWorkspaceAccessRequests(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/access-requests/`);
  }

  async getWorkspaceAccessRequestsCount(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/access-requests/count/`);
  }

  async approveWorkspaceAccessRequest(workspaceId, requestId, role) {
    return this.fetch(
      `/v1/workspaces/${workspaceId}/access-requests/${requestId}/approve/`,
      {
        method: "POST",
        body: JSON.stringify({ role: role || "viewer" }),
      },
    );
  }

  async declineWorkspaceAccessRequest(workspaceId, requestId) {
    return this.fetch(
      `/v1/workspaces/${workspaceId}/access-requests/${requestId}/decline/`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
  }

  /** Workspace sub-teams (`Team` model): `/api/v1/<workspace_id>/teams/` */
  async listTeams(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/teams/`);
  }

  async createTeam(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/teams/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateTeam(workspaceId, teamId, data) {
    return this.fetch(`/v1/${workspaceId}/teams/${teamId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteTeam(workspaceId, teamId) {
    return this.fetch(`/v1/${workspaceId}/teams/${teamId}/`, {
      method: "DELETE",
    });
  }

  async addTeamMember(workspaceId, teamId, userId, role) {
    return this.fetch(`/v1/${workspaceId}/teams/${teamId}/members/`, {
      method: "POST",
      body: JSON.stringify({ user_id: userId, role }),
    });
  }

  async removeTeamMember(workspaceId, teamId, userId) {
    return this.fetch(
      `/v1/${workspaceId}/teams/${teamId}/members/${userId}/`,
      {
        method: "DELETE",
      },
    );
  }

  // Tag Management
  async getTags(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/tags/`);
  }

  async createTag(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/tags/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateTag(workspaceId, tagId, data) {
    return this.fetch(`/v1/${workspaceId}/tags/${tagId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteTag(workspaceId, tagId) {
    return this.fetch(`/v1/${workspaceId}/tags/${tagId}/`, {
      method: "DELETE",
    });
  }

  // Categories & Types
  async getCategories(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/categories/`);
  }

  async getEventTypes(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/types/`);
  }

  // Workspace Settings
  async getWorkspaceSettings(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/settings/`);
  }

  async updateWorkspaceSettings(workspaceId, data) {
    return this.fetch(`/v1/workspaces/${workspaceId}/settings/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async getWorkspacePublicHosts(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/public-hosts/`);
  }

  async createWorkspacePublicHost(workspaceId, data) {
    return this.fetch(`/v1/workspaces/${workspaceId}/public-hosts/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async deleteWorkspacePublicHost(workspaceId, hostId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/public-hosts/${hostId}/`, {
      method: "DELETE",
    });
  }

  async verifyWorkspacePublicHost(workspaceId, hostId, data = {}) {
    return this.fetch(
      `/v1/workspaces/${workspaceId}/public-hosts/${hostId}/verify/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async setWorkspacePublicHostPrimary(workspaceId, hostId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/public-hosts/${hostId}/`, {
      method: "PATCH",
      body: JSON.stringify({ is_primary: true }),
    });
  }

  async getWorkspaceBilling(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/billing/`);
  }

  async getWorkspaceCreditBalance(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/credits/balance/`);
  }

  async createWorkspaceBillingCheckout(workspaceId, data = {}) {
    return this.fetch(`/v1/workspaces/${workspaceId}/billing/checkout/`, {
      method: "POST",
      body: JSON.stringify(withCheckoutReturnOrigin(data)),
    });
  }

  async changeWorkspaceBillingPlan(workspaceId, data = {}) {
    return this.fetch(`/v1/workspaces/${workspaceId}/billing/change-plan/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async createWorkspaceCreditPackCheckout(workspaceId, data = {}) {
    return this.fetch(
      `/v1/workspaces/${workspaceId}/billing/credit-packs/checkout/`,
      {
        method: "POST",
        body: JSON.stringify(withCheckoutReturnOrigin(data)),
      },
    );
  }

  async confirmWorkspaceCreditPackCheckout(workspaceId, data = {}) {
    return this.fetch(
      `/v1/workspaces/${workspaceId}/billing/credit-packs/confirm/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async createWorkspaceBillingPortal(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/billing/portal/`, {
      method: "POST",
      body: JSON.stringify(withCheckoutReturnOrigin({})),
    });
  }

  async getWorkspaceCurrencies(workspaceId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/currencies/`);
  }

  async createWorkspaceCurrency(workspaceId, data) {
    return this.fetch(`/v1/workspaces/${workspaceId}/currencies/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateWorkspaceCurrency(workspaceId, currencyId, data) {
    return this.fetch(`/v1/workspaces/${workspaceId}/currencies/${currencyId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteWorkspaceCurrency(workspaceId, currencyId) {
    return this.fetch(`/v1/workspaces/${workspaceId}/currencies/${currencyId}/`, {
      method: "DELETE",
    });
  }

  async setWorkspaceBaseCurrency(workspaceId, currencyId) {
    return this.fetch(
      `/v1/workspaces/${workspaceId}/currencies/${currencyId}/set-base/`,
      { method: "POST" },
    );
  }

  /**
   * Current user's UI preferences for this workspace (WorkspaceMembership.ui_preferences).
   * Responses also include `listing_view_defaults` (built-in view ids + labels, e.g. "All View").
   */
  async getWorkspaceMemberUiPreferences(workspaceId, options = {}) {
    const { silentNetwork = true } = options;
    return this.fetch(`/v1/workspaces/${workspaceId}/me/ui-preferences/`, {
      silent401: true,
      silentNetwork,
    });
  }

  /** Deep-merge partial ui_preferences (e.g. { listings: { leads: { ... } } }). Response includes `listing_view_defaults`. */
  async patchWorkspaceMemberUiPreferences(workspaceId, partialUiPreferences) {
    return this.fetch(`/v1/workspaces/${workspaceId}/me/ui-preferences/`, {
      method: "PATCH",
      body: JSON.stringify({ ui_preferences: partialUiPreferences }),
    });
  }

  // Business Cards Workspace Operations
  async getWorkspaceBusinessCardsStatus(workspaceId) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-cards/status/`,
    );
  }

  async batchCreateBusinessCards(workspaceId, items) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-cards/batch/`,
      {
        method: "POST",
        body: JSON.stringify({ items }),
      },
    );
  }

  /** Current user's card in the active workspace (member-safe). */
  async saveOwnBusinessCard(data, isUpdate) {
    return this.fetch("/v1/users/business-card/", {
      method: isUpdate ? "PATCH" : "POST",
      body: JSON.stringify(data),
    });
  }

  async getBusinessCardPresignedUrl(workspaceId, data) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-cards/presigned-url/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async batchDeleteBusinessCards(workspaceId, ids) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-cards/batch/`,
      {
        method: "DELETE",
        body: JSON.stringify({ ids }),
      },
    );
  }

  /** Popl-style: apply a template to users, a team, or the whole workspace. */
  async applyWorkspaceBusinessCardTemplate(workspaceId, body) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-cards/apply-template/`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  }

  async getWorkspaceBusinessCardDetail(workspaceId, cardId) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-cards/${cardId}/`,
    );
  }

  async updateWorkspaceBusinessCardDetail(workspaceId, cardId, data) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-cards/${cardId}/`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      },
    );
  }

  /** Authenticated PNG download (attachment) as Blob for save-as. */
  getBusinessCardImageBlob(workspaceId, cardId) {
    return this.getBlob(
      `/v1/users/workspaces/${workspaceId}/business-cards/${cardId}/image/`,
    );
  }

  // Business Card Templates
  async getBusinessCardTemplates(workspaceId) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-card-templates/`,
    );
  }

  async getBusinessCardTemplate(workspaceId, templateId) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-card-templates/${templateId}/`,
    );
  }

  async createBusinessCardTemplate(workspaceId, data) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-card-templates/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async updateBusinessCardTemplate(workspaceId, templateId, data) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-card-templates/${templateId}/`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      },
    );
  }

  async deleteBusinessCardTemplate(workspaceId, templateId) {
    return this.fetch(
      `/v1/users/workspaces/${workspaceId}/business-card-templates/${templateId}/`,
      {
        method: "DELETE",
      },
    );
  }

  // Email Templates
  async getEmailTemplates(workspaceId, category = null) {
    const url = category
      ? `/v1/${workspaceId}/email-templates/?category=${category}`
      : `/v1/${workspaceId}/email-templates/`;
    return this.fetch(url);
  }

  async getEmailTemplate(workspaceId, templateId) {
    return this.fetch(`/v1/${workspaceId}/email-templates/${templateId}/`);
  }

  async createEmailTemplate(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/email-templates/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateEmailTemplate(workspaceId, templateId, data) {
    return this.fetch(`/v1/${workspaceId}/email-templates/${templateId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteEmailTemplate(workspaceId, templateId) {
    return this.fetch(`/v1/${workspaceId}/email-templates/${templateId}/`, {
      method: "DELETE",
    });
  }

  async getEmailTemplateVariables(workspaceId, category = null) {
    const url = category
      ? `/v1/${workspaceId}/email-templates/variables/?category=${category}`
      : `/v1/${workspaceId}/email-templates/variables/`;
    return this.fetch(url);
  }

  async getEmailTemplateTriggers(workspaceId, category = null) {
    const url = category
      ? `/v1/${workspaceId}/email-templates/triggers/?category=${category}`
      : `/v1/${workspaceId}/email-templates/triggers/`;
    return this.fetch(url);
  }

  async testEmailTemplate(workspaceId, templateId, toEmail) {
    return this.fetch(
      `/v1/${workspaceId}/email-templates/${templateId}/test/`,
      {
        method: "POST",
        body: JSON.stringify({ to_email: toEmail }),
      },
    );
  }

  async getEmailTemplateDefaultContent(workspaceId, triggerType) {
    const normalized = (triggerType || "").trim();
    if (!normalized) {
      return { subject: "", body_html: "" };
    }
    return this.fetch(
      `/v1/${workspaceId}/email-templates/default-content/?trigger_type=${encodeURIComponent(normalized)}`,
    );
  }

  // Email Campaigns
  async getMailboxConnections(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/mailbox-connections/`);
  }

  async connectMailbox(workspaceId, { provider, redirect_uri, app_domain }) {
    return this.fetch(`/v1/${workspaceId}/mailbox-connections/connect/`, {
      method: "POST",
      body: JSON.stringify({ provider, redirect_uri, app_domain }),
    });
  }

  async completeMailboxOAuth(workspaceId, body) {
    return this.fetch(`/v1/${workspaceId}/mailbox-connections/callback/`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async disconnectMailbox(workspaceId, connectionId) {
    return this.fetch(`/v1/${workspaceId}/mailbox-connections/${connectionId}/`, {
      method: "DELETE",
    });
  }

  async testMailboxConnection(workspaceId, connectionId) {
    return this.fetch(
      `/v1/${workspaceId}/mailbox-connections/${connectionId}/test/`,
      { method: "POST" },
    );
  }

  async createSmtpMailbox(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/mailbox-connections/smtp/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateSmtpMailbox(workspaceId, connectionId, data) {
    return this.fetch(
      `/v1/${workspaceId}/mailbox-connections/${connectionId}/smtp/`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      },
    );
  }

  async setDefaultMailbox(workspaceId, connectionId) {
    return this.fetch(
      `/v1/${workspaceId}/mailbox-connections/${connectionId}/set-default/`,
      { method: "POST" },
    );
  }

  async updateMailboxConnection(workspaceId, connectionId, data) {
    return this.fetch(`/v1/${workspaceId}/mailbox-connections/${connectionId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async getEmailCampaigns(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/email-campaigns/`);
  }

  async getEmailCampaign(workspaceId, campaignId) {
    return this.fetch(`/v1/${workspaceId}/email-campaigns/${campaignId}/`);
  }

  async createEmailCampaign(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/email-campaigns/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateEmailCampaign(workspaceId, campaignId, data) {
    return this.fetch(`/v1/${workspaceId}/email-campaigns/${campaignId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteEmailCampaign(workspaceId, campaignId) {
    return this.fetch(`/v1/${workspaceId}/email-campaigns/${campaignId}/`, {
      method: "DELETE",
    });
  }

  async previewCampaignAudience(workspaceId, campaignId) {
    return this.fetch(
      `/v1/${workspaceId}/email-campaigns/${campaignId}/preview-audience/`,
    );
  }

  async getCampaignSendEstimate(workspaceId, campaignId) {
    return this.fetch(
      `/v1/${workspaceId}/email-campaigns/${campaignId}/send-estimate/`,
    );
  }

  async getEmailCampaignAnalytics(workspaceId, campaignId) {
    return this.fetch(
      `/v1/${workspaceId}/email-campaigns/${campaignId}/analytics/`,
    );
  }

  async sendEmailCampaign(workspaceId, campaignId, data = {}) {
    return this.fetch(`/v1/${workspaceId}/email-campaigns/${campaignId}/send/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async cancelEmailCampaign(workspaceId, campaignId) {
    return this.fetch(`/v1/${workspaceId}/email-campaigns/${campaignId}/cancel/`, {
      method: "POST",
    });
  }

  async getOutreachAutomations(workspaceId, params = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.fetch(`/v1/${workspaceId}/outreach-automations/${suffix}`);
  }

  async getOutreachOverlaps(workspaceId, { trigger, scope_type, scope_id } = {}) {
    const qs = new URLSearchParams();
    if (trigger) qs.set("trigger", trigger);
    if (scope_type) qs.set("scope_type", scope_type);
    if (scope_id) qs.set("scope_id", scope_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.fetch(`/v1/${workspaceId}/outreach-automations/overlaps/${suffix}`);
  }

  async pauseOutreachAutomation(workspaceId, { id, paused }) {
    return this.fetch(`/v1/${workspaceId}/outreach-automations/pause/`, {
      method: "POST",
      body: JSON.stringify({ id, paused }),
    });
  }

  async getEmailSequences(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/`);
  }

  async getEmailSequence(workspaceId, sequenceId) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/${sequenceId}/`);
  }

  async createEmailSequence(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async getWhatsAppCampaigns(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/whatsapp-campaigns/`);
  }

  async getWhatsAppCampaign(workspaceId, campaignId) {
    return this.fetch(`/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/`);
  }

  async createWhatsAppCampaign(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/whatsapp-campaigns/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateWhatsAppCampaign(workspaceId, campaignId, data) {
    return this.fetch(`/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteWhatsAppCampaign(workspaceId, campaignId) {
    return this.fetch(`/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/`, {
      method: "DELETE",
    });
  }

  async duplicateLinkedInSequence(workspaceId, sequenceId) {
    return this.fetch(
      `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/duplicate/`,
      { method: "POST" },
    );
  }

  async duplicateWhatsAppCampaign(workspaceId, campaignId) {
    return this.fetch(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/duplicate/`,
      { method: "POST" },
    );
  }

  async archiveWhatsAppCampaign(workspaceId, campaignId) {
    return this.fetch(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/archive/`,
      { method: "POST" },
    );
  }
  async updateEmailSequence(workspaceId, sequenceId, data) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/${sequenceId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteEmailSequence(workspaceId, sequenceId) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/${sequenceId}/`, {
      method: "DELETE",
    });
  }

  async duplicateEmailSequence(workspaceId, sequenceId) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/duplicate/`,
      { method: "POST" },
    );
  }

  async activateEmailSequence(workspaceId, sequenceId) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/${sequenceId}/activate/`, {
      method: "POST",
    });
  }

  async pauseEmailSequence(workspaceId, sequenceId) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/${sequenceId}/pause/`, {
      method: "POST",
    });
  }

  async archiveEmailSequence(workspaceId, sequenceId) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/archive/`,
      { method: "POST" },
    );
  }

  async getEmailUnsubscribes(workspaceId, params = {}) {
    return this.fetch(`/v1/${workspaceId}/email-unsubscribes/`, { params });
  }

  async createEmailUnsubscribe(workspaceId, email) {
    return this.fetch(`/v1/${workspaceId}/email-unsubscribes/`, {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  async deleteEmailUnsubscribe(workspaceId, unsubscribeId) {
    return this.fetch(
      `/v1/${workspaceId}/email-unsubscribes/${unsubscribeId}/`,
      { method: "DELETE" },
    );
  }

  async getEmailSequenceAnalytics(workspaceId, sequenceId) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/analytics/`,
    );
  }

  async getSequenceSendActivity(workspaceId, sequenceId, params = {}) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/send-activity/`,
      { params },
    );
  }

  async getSequenceEnrollments(workspaceId, sequenceId, params = {}) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/enrollments/`,
      { params },
    );
  }

  async enrollLeadsInSequence(workspaceId, sequenceId, leadIds) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/enrollments/`,
      {
        method: "POST",
        body: JSON.stringify({ lead_ids: leadIds }),
      },
    );
  }

  async removeSequenceEnrollments(workspaceId, sequenceId, data = {}) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/enrollments/`,
      {
        method: "DELETE",
        body: JSON.stringify(data),
      },
    );
  }

  async previewSequenceAudience(workspaceId, sequenceId, params = {}) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/preview-audience/`,
      { params },
    );
  }

  async previewLinkedInSequenceAudience(workspaceId, sequenceId, params = {}) {
    if (!sequenceId || sequenceId === "draft") {
      return this.fetch(
        `/v1/${workspaceId}/linkedin-sequences/preview-audience/`,
        {
          method: "POST",
          body: JSON.stringify({
            audience_filter: params.audience_filter || params,
            sample_size: params.sample_size,
            offset: params.offset,
          }),
        },
      );
    }
    return this.fetch(
      `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/preview-audience/`,
      { params },
    );
  }

  async enrollSequenceAudience(workspaceId, sequenceId, data = {}) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/enroll-audience/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async enrollLinkedInSequenceAudience(workspaceId, sequenceId, data = {}) {
    return this.fetch(
      `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/enroll-audience/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async getSequenceSteps(workspaceId, sequenceId) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/${sequenceId}/steps/`);
  }

  async createSequenceStep(workspaceId, sequenceId, data) {
    return this.fetch(`/v1/${workspaceId}/email-sequences/${sequenceId}/steps/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateSequenceStep(workspaceId, sequenceId, stepId, data) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/steps/${stepId}/`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      },
    );
  }

  async previewSequenceSpamCheck(workspaceId, sequenceId, data) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/preview-spam-check/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async sendSequenceTestEmail(workspaceId, sequenceId, data) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/send-test/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async deleteSequenceStep(workspaceId, sequenceId, stepId) {
    return this.fetch(
      `/v1/${workspaceId}/email-sequences/${sequenceId}/steps/${stepId}/`,
      { method: "DELETE" },
    );
  }

  async getEmailSendLogs(workspaceId, params = {}) {
    const qs = new URLSearchParams(params).toString();
    const url = qs
      ? `/v1/${workspaceId}/email-send-logs/?${qs}`
      : `/v1/${workspaceId}/email-send-logs/`;
    return this.fetch(url);
  }

  async getCampaignReplies(workspaceId, params = {}) {
    const cleaned = {};
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        cleaned[key] = value;
      }
    });
    const qs = new URLSearchParams(cleaned).toString();
    const url = qs
      ? `/v1/${workspaceId}/campaign-replies/?${qs}`
      : `/v1/${workspaceId}/campaign-replies/`;
    return this.fetch(url);
  }

  async syncCampaignReplies(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/campaign-replies/sync/`);
  }

  async getCampaignReplyThread(workspaceId, threadId) {
    return this.fetch(
      `/v1/${workspaceId}/campaign-replies/${encodeURIComponent(threadId)}/`,
    );
  }

  async replyCampaignThread(workspaceId, threadId, body) {
    return this.fetch(
      `/v1/${workspaceId}/campaign-replies/${encodeURIComponent(threadId)}/reply/`,
      {
        method: "POST",
        body: JSON.stringify({ body }),
      },
    );
  }

  async markCampaignReplyHandled(workspaceId, threadId) {
    return this.fetch(
      `/v1/${workspaceId}/campaign-replies/${encodeURIComponent(threadId)}/mark-handled/`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
  }

  // Dashboard

  /**
   * Fetch KPI summary cards.
   * @param {string} workspaceId
   * @param {{ start: string, end: string, eventId?: string }} params
   */
  async getDashboardKpis(workspaceId, { start, end, eventId = "all" } = {}) {
    const qs = new URLSearchParams({ start, end, event_id: eventId }).toString();
    return this.fetch(`/v1/${workspaceId}/dashboard/kpis/?${qs}`);
  }

  /**
   * KPI cards + chart data in one request (dashboard initial load).
   * @param {string} workspaceId
   * @param {{ start: string, end: string, eventId?: string }} params
   */
  async getDashboardBootstrap(workspaceId, { start, end, eventId = "all" } = {}) {
    const qs = new URLSearchParams({ start, end, event_id: eventId }).toString();
    try {
      return await this.fetch(`/v1/${workspaceId}/dashboard/bootstrap/?${qs}`);
    } catch (error) {
      // Older backends expose kpis + charts separately (bootstrap added in perf rollout).
      if (error?.status === 404) {
        const [kpis, charts] = await Promise.all([
          this.getDashboardKpis(workspaceId, { start, end, eventId }),
          this.getDashboardCharts(workspaceId, { start, end, eventId }),
        ]);
        return { kpis, charts, secondary: null };
      }
      throw error;
    }
  }

  /**
   * Fetch chart data (event-engagement line chart + expenses pie chart).
   * @param {string} workspaceId
   * @param {{ start: string, end: string, eventId?: string }} params
   */
  async getDashboardCharts(workspaceId, { start, end, eventId = "all" } = {}) {
    const qs = new URLSearchParams({ start, end, event_id: eventId }).toString();
    return this.fetch(`/v1/${workspaceId}/dashboard/charts/?${qs}`);
  }

  /**
   * Fetch workspace-wide Top Performers leaderboard.
   * @param {string} workspaceId
   * @param {{ start: string, end: string, eventId?: string, metric?: "leads"|"scans"|"total", limit?: number }} params
   */
  async getDashboardTopPerformers(
    workspaceId,
    { start, end, eventId = "all", metric = "leads", limit = 10 } = {},
  ) {
    const params = new URLSearchParams();
    if (start) params.set("start", start);
    if (end) params.set("end", end);
    if (eventId) params.set("event_id", eventId);
    if (metric) params.set("metric", metric);
    if (limit) params.set("limit", String(limit));
    const qs = params.toString();
    return this.fetch(
      `/v1/${workspaceId}/dashboard/top-performers/${qs ? `?${qs}` : ""}`,
    );
  }

  /**
   * Personal feed: open tasks on leads assigned to the logged-in user in this
   * workspace. Completed tasks are excluded server-side.
   *
   * Returns ONE bucket per call, paginated server-side — ask for the next page
   * rather than slicing client-side.
   *
   * Separate endpoint from the workspace-wide dashboard calls above, and from
   * the general task CRUD API under /events/<eventId>/tasks/.
   *
   * Optional filters (priority, status, eventId, q) narrow both the rows and
   * the bucket counts in `summary`.
   * @param {string} workspaceId
   * @param {{ bucket?: "current"|"upcoming"|"pending"|"overdue"|"all", page?: number, pageSize?: number, priority?: string, status?: string, eventId?: string, q?: string }} params
   */
  async getDashboardMyTasks(
    workspaceId,
    {
      bucket = "current",
      page = 1,
      pageSize = 5,
      priority,
      status,
      eventId,
      q,
    } = {},
  ) {
    const params = new URLSearchParams();
    if (bucket) params.set("bucket", bucket);
    if (page) params.set("page", String(page));
    if (pageSize) params.set("page_size", String(pageSize));
    if (priority && priority !== "all") params.set("priority", priority);
    if (status && status !== "all") params.set("status", status);
    if (eventId && eventId !== "all") params.set("event_id", eventId);
    if (q && q.trim()) params.set("q", q.trim());
    const qs = params.toString();
    return this.fetch(
      `/v1/${workspaceId}/dashboard/my-tasks/${qs ? `?${qs}` : ""}`,
    );
  }

  // ---------------------------------------------------------------------
  // Insights (workspace-wide analytics page)
  // ---------------------------------------------------------------------
  _insightsQs({ start, end, eventId = "all", teamId = "all", memberId = "all", cardId = "" } = {}) {
    const params = new URLSearchParams();
    if (start) params.set("start", start);
    if (end) params.set("end", end);
    if (eventId) params.set("event_id", eventId);
    if (teamId) params.set("team_id", teamId);
    if (memberId) params.set("member_id", memberId);
    if (cardId) params.set("card_id", cardId);
    return params.toString();
  }

  async getInsightsSummary(workspaceId, filters = {}) {
    const qs = this._insightsQs(filters);
    return this.fetch(
      `/v1/${workspaceId}/dashboard/insights/summary/${qs ? `?${qs}` : ""}`,
    );
  }

  async getInsightsSeries(workspaceId, filters = {}) {
    const qs = this._insightsQs(filters);
    return this.fetch(
      `/v1/${workspaceId}/dashboard/insights/series/${qs ? `?${qs}` : ""}`,
    );
  }

  async getInsightsBreakdowns(workspaceId, filters = {}) {
    const qs = this._insightsQs(filters);
    return this.fetch(
      `/v1/${workspaceId}/dashboard/insights/breakdowns/${qs ? `?${qs}` : ""}`,
    );
  }

  async getDemoBookingsReport(workspaceId, filters = {}) {
    const params = new URLSearchParams();
    if (filters.start) params.set("start", filters.start);
    if (filters.end) params.set("end", filters.end);
    if (filters.status && filters.status !== "all") params.set("status", filters.status);
    if (filters.source && filters.source !== "all") params.set("source", filters.source);
    if (filters.mode && filters.mode !== "all") params.set("mode", filters.mode);
    if (filters.sales_rep && filters.sales_rep !== "all") {
      params.set("sales_rep", filters.sales_rep);
    }
    if (filters.workspace_event_id && filters.workspace_event_id !== "all") {
      params.set("workspace_event_id", filters.workspace_event_id);
    }
    const qs = params.toString();
    return this.fetch(
      `/v1/${workspaceId}/dashboard/reports/demo-bookings/${qs ? `?${qs}` : ""}`,
    );
  }

  async getLeadsReport(workspaceId, filters = {}) {
    const params = new URLSearchParams();
    if (filters.start) params.set("start", filters.start);
    if (filters.end) params.set("end", filters.end);
    if (filters.status && filters.status !== "all") params.set("status", filters.status);
    if (filters.source && filters.source !== "all") params.set("source", filters.source);
    if (filters.event_id && filters.event_id !== "all") {
      params.set("event_id", filters.event_id);
    }
    if (filters.team_id && filters.team_id !== "all") {
      params.set("team_id", filters.team_id);
    }
    const qs = params.toString();
    return this.fetch(
      `/v1/${workspaceId}/dashboard/reports/leads/${qs ? `?${qs}` : ""}`,
    );
  }

  async getExpensesReport(workspaceId, filters = {}) {
    const params = new URLSearchParams();
    if (filters.start) params.set("start", filters.start);
    if (filters.end) params.set("end", filters.end);
    if (filters.status && filters.status !== "all") params.set("status", filters.status);
    if (filters.category && filters.category !== "all") {
      params.set("category", filters.category);
    }
    if (filters.event && filters.event !== "all") {
      params.set("event", filters.event);
    }
    const qs = params.toString();
    return this.fetch(
      `/v1/${workspaceId}/dashboard/reports/expenses/${qs ? `?${qs}` : ""}`,
    );
  }

  async getBudgetsReport(workspaceId, filters = {}) {
    const params = new URLSearchParams();
    if (filters.start) params.set("start", filters.start);
    if (filters.end) params.set("end", filters.end);
    if (filters.event && filters.event !== "all") {
      params.set("event", filters.event);
    }
    if (filters.health && filters.health !== "all") {
      params.set("health", filters.health);
    }
    const qs = params.toString();
    return this.fetch(
      `/v1/${workspaceId}/dashboard/reports/budgets/${qs ? `?${qs}` : ""}`,
    );
  }

  async getEventsReport(workspaceId, filters = {}) {
    const params = new URLSearchParams();
    if (filters.start) params.set("start", filters.start);
    if (filters.end) params.set("end", filters.end);
    if (filters.segment && filters.segment !== "all") {
      params.set("segment", filters.segment);
    }
    if (filters.objective && filters.objective !== "all") {
      params.set("objective", filters.objective);
    }
    if (filters.event_type && filters.event_type !== "all") {
      params.set("event_type", filters.event_type);
    }
    if (filters.team_id && filters.team_id !== "all") {
      params.set("team_id", filters.team_id);
    }
    const qs = params.toString();
    return this.fetch(
      `/v1/${workspaceId}/dashboard/reports/events/${qs ? `?${qs}` : ""}`,
    );
  }

  _moduleReportExportParams(module, filters = {}) {
    const params = new URLSearchParams();
    if (filters.start) params.set("start", filters.start);
    if (filters.end) params.set("end", filters.end);

    if (module === "demo-bookings") {
      if (filters.status && filters.status !== "all") params.set("status", filters.status);
      if (filters.source && filters.source !== "all") params.set("source", filters.source);
      if (filters.mode && filters.mode !== "all") params.set("mode", filters.mode);
      if (filters.sales_rep && filters.sales_rep !== "all") {
        params.set("sales_rep", filters.sales_rep);
      }
      if (filters.workspace_event_id && filters.workspace_event_id !== "all") {
        params.set("workspace_event_id", filters.workspace_event_id);
      }
    } else if (module === "leads") {
      if (filters.status && filters.status !== "all") params.set("status", filters.status);
      if (filters.source && filters.source !== "all") params.set("source", filters.source);
      if (filters.event_id && filters.event_id !== "all") {
        params.set("event_id", filters.event_id);
      }
      if (filters.team_id && filters.team_id !== "all") {
        params.set("team_id", filters.team_id);
      }
    } else if (module === "expenses") {
      if (filters.status && filters.status !== "all") params.set("status", filters.status);
      if (filters.category && filters.category !== "all") {
        params.set("category", filters.category);
      }
      if (filters.event && filters.event !== "all") {
        params.set("event", filters.event);
      }
    } else if (module === "budgets") {
      if (filters.event && filters.event !== "all") {
        params.set("event", filters.event);
      }
      if (filters.health && filters.health !== "all") {
        params.set("health", filters.health);
      }
    } else if (module === "events") {
      if (filters.segment && filters.segment !== "all") {
        params.set("segment", filters.segment);
      }
      if (filters.category && filters.category !== "all") {
        params.set("category", filters.category);
      }
      if (filters.event_type && filters.event_type !== "all") {
        params.set("event_type", filters.event_type);
      }
      if (filters.team_id && filters.team_id !== "all") {
        params.set("team_id", filters.team_id);
      }
    }

    return params;
  }

  async downloadModuleReportPdf(workspaceId, module, filters = {}) {
    const params = this._moduleReportExportParams(module, filters);
    const qs = params.toString();
    const blob = await this.getBlob(
      `/v1/${workspaceId}/dashboard/reports/${module}/export/pdf/${qs ? `?${qs}` : ""}`,
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${module}-report-${new Date().toISOString().slice(0, 10)}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }

  async getInsightsEvents(workspaceId, filters = {}) {
    const qs = this._insightsQs(filters);
    return this.fetch(
      `/v1/${workspaceId}/dashboard/insights/events/${qs ? `?${qs}` : ""}`,
    );
  }

  async getInsightsMembers(workspaceId, filters = {}) {
    const qs = this._insightsQs(filters);
    return this.fetch(
      `/v1/${workspaceId}/dashboard/insights/members/${qs ? `?${qs}` : ""}`,
    );
  }

  async getInsightsActivity(workspaceId, filters = {}, limit = 40) {
    const params = new URLSearchParams(this._insightsQs(filters));
    if (limit) params.set("limit", String(limit));
    const qs = params.toString();
    return this.fetch(
      `/v1/${workspaceId}/dashboard/insights/activity/${qs ? `?${qs}` : ""}`,
    );
  }

  async postInsightsExport(workspaceId, filters = {}) {
    const qs = this._insightsQs(filters);
    return this.fetch(
      `/v1/${workspaceId}/dashboard/insights/export/${qs ? `?${qs}` : ""}`,
      { method: "POST" },
    );
  }

  // Roles / Permissions
  async getRoles(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/roles/`);
  }

  async createRole(workspaceId, payload) {
    return this.fetch(`/v1/${workspaceId}/roles/`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async updateRole(workspaceId, roleId, payload) {
    return this.fetch(`/v1/${workspaceId}/roles/${roleId}/`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  }

  async deleteRole(workspaceId, roleId) {
    return this.fetch(`/v1/${workspaceId}/roles/${roleId}/`, {
      method: "DELETE",
    });
  }

  async getRolePermissionsTemplate(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/roles/permissions-template/`);
  }

  async updateRolePermissions(workspaceId, roleId, permissions) {
    return this.fetch(`/v1/${workspaceId}/roles/${roleId}/permissions/`, {
      method: "PATCH",
      body: JSON.stringify({ permissions }),
    });
  }

  // Notification Preferences
  async getNotificationPreferences(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/notifications/preferences/`);
  }

  async updateNotificationPreferences(workspaceId, prefs) {
    return this.fetch(`/v1/${workspaceId}/notifications/preferences/`, {
      method: "PATCH",
      body: JSON.stringify(prefs),
    });
  }

  // Developers — access tokens & webhooks
  async getDeveloperAccessTokens(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/developers/access-tokens/`);
  }

  async createDeveloperAccessToken(workspaceId, { name }) {
    return this.fetch(`/v1/${workspaceId}/developers/access-tokens/`, {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  }

  async deleteDeveloperAccessToken(workspaceId, tokenId) {
    return this.fetch(`/v1/${workspaceId}/developers/access-tokens/${tokenId}/`, {
      method: "DELETE",
    });
  }

  async getDeveloperWebhooks(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/developers/webhooks/`);
  }

  async createDeveloperWebhook(workspaceId, { target_url, events }) {
    return this.fetch(`/v1/${workspaceId}/developers/webhooks/`, {
      method: "POST",
      body: JSON.stringify({ target_url, events }),
    });
  }

  async updateDeveloperWebhook(workspaceId, webhookId, { target_url, events }) {
    return this.fetch(`/v1/${workspaceId}/developers/webhooks/${webhookId}/`, {
      method: "PATCH",
      body: JSON.stringify({ target_url, events }),
    });
  }

  async deleteDeveloperWebhook(workspaceId, webhookId) {
    return this.fetch(`/v1/${workspaceId}/developers/webhooks/${webhookId}/`, {
      method: "DELETE",
    });
  }

  async getDeveloperWebhookEvents(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/developers/webhook-events/`);
  }

  async backfillRolePermissionsDefaults(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/roles/backfill-defaults/`, {
      method: "POST",
    });
  }

  // Forms

  async getForms(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/forms/`);
  }

  async getForm(workspaceId, formId) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/`);
  }

  async createForm(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/forms/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async getFormAiStatus(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/forms/ai-status/`);
  }

  async getFormTemplates(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/forms/templates/`);
  }

  async createFormFromTemplate(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/forms/from-template/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async generateFormFromPrompt(workspaceId, { prompt, module }) {
    return this.fetch(`/v1/${workspaceId}/forms/generate-from-prompt/`, {
      method: "POST",
      body: JSON.stringify({ prompt, module }),
    });
  }

  async refineFormFromPrompt(workspaceId, formId, { prompt }) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/refine-from-prompt/`, {
      method: "POST",
      body: JSON.stringify({ prompt }),
    });
  }

  async getFormAiChat(workspaceId, formId) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/ai-chat/`);
  }

  async updateForm(workspaceId, formId, data) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteForm(workspaceId, formId) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/`, {
      method: "DELETE",
    });
  }

  async duplicateForm(workspaceId, formId) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/duplicate/`, {
      method: "POST",
    });
  }

  async publishForm(workspaceId, formId) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/publish/`, {
      method: "POST",
    });
  }

  async unpublishForm(workspaceId, formId) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/unpublish/`, {
      method: "POST",
    });
  }

  async getFormSubmissions(workspaceId, formId, params = {}) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/submissions/`, {
      params,
    });
  }

  async patchFormSubmission(workspaceId, formId, submissionId, data) {
    return this.fetch(
      `/v1/${workspaceId}/forms/${formId}/submissions/${submissionId}/`,
      { method: "PATCH", body: JSON.stringify(data) },
    );
  }

  async getFormAnalytics(workspaceId, formId) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/analytics/`);
  }

  async getFormPreview(workspaceId, formId) {
    return this.fetch(`/v1/${workspaceId}/forms/${formId}/preview/`);
  }

  async convertSubmissionToLead(workspaceId, formId, submissionId) {
    return this.fetch(
      `/v1/${workspaceId}/forms/${formId}/submissions/${submissionId}/convert-to-lead/`,
      { method: "POST" }
    );
  }

  // Landing pages (workspace templates)
  async getLandingPages(workspaceId, params = {}) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/`, { params });
  }

  async createLandingPage(workspaceId, data) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async getLandingPage(workspaceId, landingPageId) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/${landingPageId}/`);
  }

  async updateLandingPage(workspaceId, landingPageId, data) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/${landingPageId}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteLandingPage(workspaceId, landingPageId) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/${landingPageId}/`, {
      method: "DELETE",
    });
  }

  async getLandingAiStatus(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/ai-status/`);
  }

  async getBuiltinLandingTemplates(workspaceId) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/builtin-templates/`);
  }

  async generateLandingFromPrompt(workspaceId, { prompt, is_default = false }) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/generate-from-prompt/`, {
      method: "POST",
      body: JSON.stringify({ prompt, is_default }),
    });
  }

  async refineLandingFromPrompt(workspaceId, landingPageId, { prompt }) {
    return this.fetch(
      `/v1/${workspaceId}/landing-pages/${landingPageId}/refine-from-prompt/`,
      {
        method: "POST",
        body: JSON.stringify({ prompt }),
      },
    );
  }

  async getLandingAiChat(workspaceId, landingPageId) {
    return this.fetch(`/v1/${workspaceId}/landing-pages/${landingPageId}/ai-chat/`);
  }

  async refineEventLandingFromPrompt(workspaceId, eventId, { prompt }) {
    return this.fetch(
      `/v1/${workspaceId}/events/${eventId}/landing/refine-from-prompt/`,
      {
        method: "POST",
        body: JSON.stringify({ prompt }),
      },
    );
  }

  async getEventLandingAiChat(workspaceId, eventId) {
    return this.fetch(`/v1/${workspaceId}/events/${eventId}/landing/ai-chat/`);
  }

  async applyEventLandingTemplate(
    workspaceId,
    eventId,
    { template_id = null, name = undefined } = {},
  ) {
    const body = { template_id };
    if (name !== undefined) body.name = name;
    return this.fetch(
      `/v1/${workspaceId}/events/${eventId}/landing/apply-template/`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  }

  // --- Platform admin portal (curated event directory) ---

  async getPlatformAccess() {
    return this.fetch("/v1/platform/me/");
  }

  async getPlatformCreditSummary(params = {}) {
    return this.fetch("/v1/platform/credits/summary/", { params });
  }

  async searchPlatformWorkspaces(params = {}) {
    return this.fetch("/v1/platform/workspaces/", { params });
  }

  async getPlatformWorkspace(workspaceId) {
    return this.fetch(`/v1/platform/workspaces/${workspaceId}/`);
  }

  async getPlatformWorkspaceDeletePreview(workspaceId) {
    return this.fetch(`/v1/platform/workspaces/${workspaceId}/delete/preview/`);
  }

  async deletePlatformWorkspace(workspaceId, { confirmation_name, confirm }) {
    return this.fetch(`/v1/platform/workspaces/${workspaceId}/delete/`, {
      method: "POST",
      body: JSON.stringify({ confirmation_name, confirm }),
    });
  }

  async getPlatformWorkspaceCreditLedger(workspaceId, params = {}) {
    return this.fetch(`/v1/platform/workspaces/${workspaceId}/credits/ledger/`, {
      params,
    });
  }

  async provisionPlatformWorkspace({ workspace_name, owner_email }) {
    // Events workspaces are team; backend starts a 14-day Professional trial.
    const body = { workspace_name, plan_segment: "team" };
    if (owner_email) {
      body.owner_email = owner_email;
    }
    return this.fetch("/v1/platform/workspaces/provision/", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async listPlatformAdmins() {
    return this.fetch("/v1/platform/admins/");
  }

  async grantPlatformAdmin({ email, role }) {
    return this.fetch("/v1/platform/admins/", {
      method: "POST",
      body: JSON.stringify({ email, role }),
    });
  }

  async updatePlatformAdmin(id, data) {
    return this.fetch(`/v1/platform/admins/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async revokePlatformAdmin(id) {
    return this.fetch(`/v1/platform/admins/${id}/`, {
      method: "DELETE",
    });
  }

  async listEventDirectoryEntries(params = {}) {
    return this.fetch("/v1/platform/event-directory/", { params });
  }

  async getEventDirectoryEntry(id) {
    return this.fetch(`/v1/platform/event-directory/${id}/`);
  }

  async createEventDirectoryEntry(data) {
    return this.fetch("/v1/platform/event-directory/", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateEventDirectoryEntry(id, data) {
    return this.fetch(`/v1/platform/event-directory/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async archiveEventDirectoryEntry(id) {
    return this.fetch(`/v1/platform/event-directory/${id}/`, {
      method: "DELETE",
    });
  }

  async bulkArchiveEventDirectoryEntries(ids) {
    return this.fetch("/v1/platform/event-directory/bulk-delete/", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
  }

  async deleteAllEventDirectoryEntries({
    hard = true,
    status = "published",
  } = {}) {
    // Always scope by status so "Delete all" on a tab cannot wipe the other tab.
    // Full wipe requires status: "all" + confirm DELETE_ENTIRE_DIRECTORY (not used in UI).
    const scoped = status && status !== "all";
    return this.fetch("/v1/platform/event-directory/bulk-delete/", {
      method: "POST",
      body: JSON.stringify({
        delete_all: true,
        hard,
        status: status || "published",
        confirm: scoped ? "DELETE_ALL" : "DELETE_ENTIRE_DIRECTORY",
      }),
    });
  }

  async previewEventDirectoryImport(file) {
    const formData = new FormData();
    formData.append("file", file);
    return this.fetch("/v1/platform/event-directory/import/preview/", {
      method: "POST",
      body: formData,
    });
  }

  async importEventDirectoryCsv(file, { upsert_by = "slug", use_ai_enrichment = false, ai_mode = "gaps_only" } = {}) {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upsert_by", upsert_by);
    if (use_ai_enrichment) {
      formData.append("use_ai_enrichment", "true");
      formData.append("ai_mode", ai_mode);
    }
    return this.fetch("/v1/platform/event-directory/import/", {
      method: "POST",
      body: formData,
    });
  }

  async getEventDirectoryImport(batchId) {
    return this.fetch(`/v1/platform/event-directory/imports/${batchId}/`);
  }

  async listEventDirectoryImports() {
    return this.fetch("/v1/platform/event-directory/imports/");
  }

  async getEventDirectorySheet(params = {}) {
    return this.fetch("/v1/platform/event-directory/sheet/", { params });
  }

  async getEventDirectoryLogoPresignedUrl({ fileName, fileType }) {
    return this.fetch("/v1/platform/event-directory/logo/presigned-url/", {
      method: "POST",
      body: JSON.stringify({ fileName, fileType }),
    });
  }

  async bulkSyncEventDirectorySheet({ creates = [], updates = [], delete_ids = [] } = {}) {
    return this.fetch("/v1/platform/event-directory/sheet/bulk-sync/", {
      method: "POST",
      body: JSON.stringify({ creates, updates, delete_ids }),
    });
  }

  async exportEventDirectoryCsv({ webflow = false } = {}) {
    const accessToken = await this.getAccessToken();
    const url = new URL(`${this.baseURL}/v1/platform/event-directory/export/`);
    if (webflow) url.searchParams.set("format", "webflow");
    const response = await fetch(url.toString(), {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || err.detail || "Export failed");
    }
    return response.blob();
  }

  async getEventDirectorySheetIntegration() {
    return this.fetch("/v1/platform/event-directory/sheets/integration/");
  }

  async updateEventDirectorySheetIntegration(data) {
    return this.fetch("/v1/platform/event-directory/sheets/integration/", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async syncEventDirectorySheet({
    direction = "webflow",
    webflowSiteToken,
    webflowCollectionId,
    webflowLocaleId,
    entryIds,
  } = {}) {
    const body = { direction };
    if (webflowSiteToken) body.webflow_site_token = webflowSiteToken;
    if (webflowCollectionId !== undefined) {
      body.webflow_collection_id = webflowCollectionId;
    }
    if (webflowLocaleId !== undefined) body.webflow_locale_id = webflowLocaleId;
    if (entryIds !== undefined) body.entry_ids = entryIds;
    return this.fetch("/v1/platform/event-directory/sheets/sync/", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async verifyEventDirectoryWebflowAccess({
    webflowSiteToken,
    webflowCollectionId,
    webflowLocaleId,
  } = {}) {
    const body = {};
    if (webflowSiteToken) body.webflow_site_token = webflowSiteToken;
    if (webflowCollectionId !== undefined) {
      body.webflow_collection_id = webflowCollectionId;
    }
    if (webflowLocaleId !== undefined) body.webflow_locale_id = webflowLocaleId;
    return this.fetch("/v1/platform/event-directory/sheets/verify-webflow/", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // --- Platform site scrape sandbox ---

  async listSiteScrapes() {
    return this.fetch("/v1/platform/site-scrapes/");
  }

  async discoverSiteScrapeLinks(data) {
    return this.fetch("/v1/platform/site-scrapes/discover/", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async createSiteScrape(data) {
    return this.fetch("/v1/platform/site-scrapes/", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async getSiteScrape(jobId) {
    return this.fetch(`/v1/platform/site-scrapes/${jobId}/`);
  }

  async listSiteScrapePages(jobId) {
    return this.fetch(`/v1/platform/site-scrapes/${jobId}/pages/`);
  }

  async listSiteScrapeEntities(jobId, params = {}) {
    return this.fetch(`/v1/platform/site-scrapes/${jobId}/entities/`, { params });
  }

  async reviewSiteScrapeEntity(jobId, entityId, review_status) {
    return this.fetch(
      `/v1/platform/site-scrapes/${jobId}/entities/${entityId}/`,
      {
        method: "PATCH",
        body: JSON.stringify({ review_status }),
      },
    );
  }

  async bulkReviewSiteScrapeEntities(jobId, data) {
    return this.fetch(
      `/v1/platform/site-scrapes/${jobId}/entities/bulk-review/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async retrySiteScrape(jobId, { full = false } = {}) {
    return this.fetch(`/v1/platform/site-scrapes/${jobId}/retry/`, {
      method: "POST",
      body: JSON.stringify({ full: Boolean(full) }),
    });
  }

  async attachSiteScrape(jobId, data) {
    return this.fetch(`/v1/platform/site-scrapes/${jobId}/attach/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async publishSiteScrape(jobId, data = {}) {
    return this.fetch(`/v1/platform/site-scrapes/${jobId}/publish/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async listEventIntelligence(workspaceId, eventId, params = {}) {
    return this.fetch(`/v1/${workspaceId}/events/${eventId}/intelligence/`, {
      params,
    });
  }

  async importEventIntelligenceFromDirectory(workspaceId, eventId, data = {}) {
    return this.fetch(
      `/v1/${workspaceId}/events/${eventId}/intelligence/import-from-directory/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async applyEventIntelligenceToSignals(workspaceId, eventId) {
    return this.fetch(
      `/v1/${workspaceId}/events/${eventId}/intelligence/apply-to-signals/`,
      { method: "POST", body: JSON.stringify({}) },
    );
  }

  async enrichEventIntelligenceEntity(workspaceId, eventId, entityId) {
    return this.fetch(
      `/v1/${workspaceId}/events/${eventId}/intelligence/${entityId}/enrich/`,
      { method: "POST", body: JSON.stringify({}) },
    );
  }

  async deleteSiteScrape(jobId) {
    return this.fetch(`/v1/platform/site-scrapes/${jobId}/`, {
      method: "DELETE",
    });
  }
  /**
   * Audience endpoints for WhatsApp Campaigns
   */
  async enrollWhatsAppCampaignAudience(workspaceId, campaignId, payload) {
    return this.post(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/enroll-audience/`,
      payload,
    );
  }

  async manualEnrollWhatsAppCampaign(workspaceId, campaignId, payload) {
    return this.post(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/manual-enroll/`,
      payload,
    );
  }

  async previewWhatsAppCampaignAudience(workspaceId, campaignId, payload) {
    return this.post(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/preview-filter/`,
      payload,
    );
  }

  /** Counts behind the "in audience" vs "in campaign" cards. */
  /** `scope: "all"` widens an RSVP audience to the whole Contacts list. */
  async getWhatsAppCampaignAudienceSummary(workspaceId, campaignId, scope) {
    const qs = scope ? `?scope=${encodeURIComponent(scope)}` : "";
    return this.get(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/audience-summary/${qs}`,
    );
  }

  /** Invite people who are not contacts yet, by phone number.
   *
   * consentConfirmed is the caller asserting these people agreed to be
   * messaged. Nobody asked them — there is no form behind a pasted list — so
   * the assertion is the only consent there is, and the API refuses without it.
   */
  async addWhatsAppCampaignNumbers(workspaceId, campaignId, numbers, consentConfirmed = false) {
    return this.post(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/add-numbers/`,
      { numbers, consent_confirmed: consentConfirmed },
    );
  }

  /** The Audience tab's rows as a CSV blob. */
  async exportWhatsAppCampaignAudience(workspaceId, campaignId) {
    const accessToken = await this.getAccessToken();
    const response = await fetch(
      `${this.baseURL}/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/export-audience/`,
      { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} },
    );
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || err.detail || "Export failed");
    }
    return response.blob();
  }

  /** Bulk-add everyone in the audience who is not enrolled yet. */
  async enrollWhatsAppCampaignEligible(workspaceId, campaignId, scope) {
    const qs = scope ? `?scope=${encodeURIComponent(scope)}` : "";
    return this.post(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/enroll-eligible/${qs}`,
      {},
    );
  }

  /** Record a person's WhatsApp consent. Applies to every campaign, not one. */
  async setWhatsAppOptOut(workspaceId, campaignId, leadIds, optedOut) {
    return this.post(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/set-opt-out/`,
      { lead_ids: leadIds, opted_out: optedOut },
    );
  }

  /** Stop messaging people added by mistake; keeps their send history. */
  async removeWhatsAppCampaignLeads(workspaceId, campaignId, leadIds) {
    return this.post(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/remove-leads/`,
      { lead_ids: leadIds },
    );
  }

  /** Move a sequence step up or down. */
  async reorderWhatsAppCampaignStep(workspaceId, campaignId, stepId, direction) {
    return this.post(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/steps/${stepId}/reorder/`,
      { direction },
    );
  }

  async getWhatsAppCampaignEnrollments(workspaceId, campaignId) {
    return this.get(
      `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/enrollments/`,
    );
  }

  async getLeadSources() {
    return this.get("/v1/lead-sources/");
  }
}

export const apiClient = new ApiClient();
export default apiClient;
