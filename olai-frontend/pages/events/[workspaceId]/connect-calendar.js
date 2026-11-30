import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import apiClient from "@/lib/apiClient";
import {
  frontendOAuthRedirectUri,
  integrationsClient,
  isProviderConnected,
  storeOAuthSession,
} from "@/lib/integrations";
import { getMeUserId } from "@/lib/meProfile";
import MainLayout from "@/components/main-layout";
import { workspacePath } from "@/lib/workspacePath";

export default function ConnectCalendar() {
  const router = useRouter();
  const { data: session } = useSession();
  const [workspace, setWorkspace] = useState(null);
  const [connectedProviders, setConnectedProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);

  // useEffect(() => {
  //   if (session) {
  //     loadData();
  //     // Check for OAuth callback
  //     const urlParams = new URLSearchParams(window.location.search);
  //     const code = urlParams.get("code");
  //     const state = urlParams.get("state");
  //
  //     if (code && state) {
  //       handleOAuthCallback(code, state);
  //     }
  //   }
  // }, [session]);
  useEffect(() => {
  if (!session) return;

  loadData();

  const urlParams = new URLSearchParams(window.location.search);

  const code = urlParams.get("code");
  const state = urlParams.get("state");

  if (!code || !state) return;

  const provider =
    localStorage.getItem("oauth_provider") || "google";

  handleOAuthCallback(code, state, provider);
}, [session]);

  const loadData = async () => {
    try {
      const me = await apiClient.getMe();
      if (me.active_workspace) {
        setWorkspace(me.active_workspace);
        try {
          const ws = me.active_workspace?.id;
          if (ws) {
            const { results } = await integrationsClient.listConnections(ws);
            const googleConnected = isProviderConnected(
              results,
              "google-calendar",
              { userId: getMeUserId(me) },
            );
            setConnectedProviders(
              googleConnected ? [{ provider: "google", is_connected: true }] : [],
            );
          } else {
            setConnectedProviders([]);
          }
        } catch (err) {
          // Calendar status endpoint might not exist yet
          setConnectedProviders([]);
        }
      }
    } catch (err) {
      setError(err.message || "Failed to load data");
    } finally {
      setLoading(false);
    }
  };

  // const handleOAuthCallback = async (code, oauthState) => {
  //   if (!workspace?.id) return;
  //   try {
  //     setIsConnecting(true);
  //     await integrationsClient.completeOAuthCallback(
  //       workspace.id,
  //       "google-calendar",
  //       {
  //         provider: "google",
  //         code,
  //         state: oauthState,
  //         redirect_uri: frontendOAuthRedirectUri("google-calendar"),
  //       },
  //     );
  //
  //     setConnectedProviders([{ provider: "google" }]);
  //     setError("");
  //
  //     window.history.replaceState({}, document.title, "/connect-calendar");
  //     await loadData();
  //   } catch (err) {
  //     setError(err.message || "Failed to connect calendar");
  //   } finally {
  //     setIsConnecting(false);
  //   }
  // };
  const handleOAuthCallback = async (code, oauthState, provider) => {
  if (!workspace?.id) return;

  try {
    setIsConnecting(true);

    await integrationsClient.completeOAuthCallback(
      workspace.id,
      `${provider}-calendar`,
      {
        provider,
        code,
        state: oauthState,
        redirect_uri: frontendOAuthRedirectUri(`${provider}-calendar`),
      }
    );

    if (provider === "google") {
      setConnectedProviders((prev) => [
        ...prev.filter((p) => p.provider !== "google"),
        { provider: "google" },
      ]);
    } else {
      setConnectedProviders((prev) => [
        ...prev.filter((p) => p.provider !== "microsoft"),
        { provider: "microsoft" },
      ]);
    }

    localStorage.removeItem("oauth_provider");

    window.history.replaceState({}, "", "/connect-calendar");

    await loadData();
  } catch (err) {
    setError(err.message || "Failed to connect calendar");
  } finally {
    setIsConnecting(false);
  }
};

  // const handleConnect = async (provider) => {
  //   if (provider !== "google") {
  //     setError("Only Google Calendar is supported currently.");
  //     return;
  //   }
  //   setIsConnecting(true);
  //   setError("");
  //
  //   try {
  //     if (!workspace?.id) {
  //       setError("Workspace not found");
  //       setIsConnecting(false);
  //       return;
  //     }
  //     const redirectUri = frontendOAuthRedirectUri("google-calendar");
  //     const response = await integrationsClient.startOAuthConnect(
  //       workspace.id,
  //       "google-calendar",
  //       {
  //         provider: "google",
  //         redirect_uri: redirectUri,
  //       },
  //     );
  //     if (response.auth_url) {
  //       storeOAuthSession("google-calendar", workspace.id);
  //       window.location.href = response.auth_url;
  //     }
  //   } catch (err) {
  //     setError(err.message || "Failed to initiate OAuth");
  //     setIsConnecting(false);
  //   }
  // };
const handleConnect = async (provider) => {
  setIsConnecting(true);
  setError("");

  try {
    if (!workspace?.id) {
      setError("Workspace not found");
      setIsConnecting(false);
      return;
    }

    const connector =
      provider === "google"
        ? "google-calendar"
        : "microsoft-calendar";

    const redirectUri =
      frontendOAuthRedirectUri(connector);

    const response =
      await integrationsClient.startOAuthConnect(
        workspace.id,
        connector,
        {
          provider,
          redirect_uri: redirectUri,
        }
      );

    if (response.auth_url) {
      localStorage.setItem(
        "oauth_provider",
        provider
      );

      storeOAuthSession(
        connector,
        workspace.id
      );

      window.location.href = response.auth_url;
    }
  } catch (err) {
    setError(err.message || "Failed to initiate OAuth");
    setIsConnecting(false);
  }
};
  if (loading) {
    return (
      <MainLayout>
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
        </div>
      </MainLayout>
    );
  }

  if (!workspace) {
    return (
      <MainLayout>
        <div className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
          <div className="px-4 py-6 sm:px-0">
            <h1 className="text-2xl font-bold text-gray-900">
              Connect Calendar
            </h1>
            <p className="mt-2 text-gray-600">
              No workspace available. Please join a workspace first.
            </p>
          </div>
        </div>
      </MainLayout>
    );
  }

  const isGoogleConnected = connectedProviders.some(
    (p) => p.provider === "google",
  );
  const isMicrosoftConnected = connectedProviders.some(
    (p) => p.provider === "microsoft" || p.provider === "outlook",
  );

  return (
    <MainLayout>
      <div className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="px-4 py-6 sm:px-0">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            Connect Calendar
          </h1>
          <p className="text-gray-600 mb-6">
            Connect your calendar to sync events
          </p>

          {error && (
            <div className="mb-4 rounded-md bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          <div style={{ marginTop: "30px" }}>
            <div
              style={{
                marginBottom: "20px",
                padding: "20px",
                border: "1px solid #ddd",
                borderRadius: "8px",
              }}
            >
              <h3>Google Calendar</h3>
              {isGoogleConnected ? (
                <div>
                  <span style={{ color: "green", fontWeight: "bold" }}>
                    ✓ Connected
                  </span>
                  <p>Your Google Calendar is connected</p>
                </div>
              ) : (
                <button
                  className="btn btn-primary"
                  onClick={() => handleConnect("google")}
                  disabled={isConnecting}
                >
                  {isConnecting ? "Connecting..." : "Connect Google Calendar"}
                </button>
              )}
            </div>

            <div
              style={{
                padding: "20px",
                border: "1px solid #ddd",
                borderRadius: "8px",
              }}
            >
              <h3>Microsoft Outlook</h3>
              {isMicrosoftConnected ? (
                <div>
                  <span style={{ color: "green", fontWeight: "bold" }}>
                    ✓ Connected
                  </span>
                  <p>Your Microsoft Calendar is connected</p>
                </div>
              ) : (
                <button
                  className="btn btn-primary"
                  onClick={() => handleConnect("microsoft")}
                  disabled={isConnecting}
                >
                  {isConnecting
                    ? "Connecting..."
                    : "Connect Microsoft Calendar"}
                </button>
              )}
            </div>
          </div>

          <div className="mt-6">
            <a
              href={
                workspace?.id
                  ? workspacePath(workspace.id, "/dashboard")
                  : "/"
              }
              className="text-indigo-600 hover:text-indigo-500"
            >
              ← Back to Dashboard
            </a>
          </div>
        </div>
      </div>
    </MainLayout>
  );
}
