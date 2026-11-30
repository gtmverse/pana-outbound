import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { ChevronRight, ChevronLeft } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { onboardingService } from "@/lib/onboardingService";
import {
  frontendOAuthRedirectUri,
  integrationsClient,
  isProviderConnected,
  storeOAuthSession,
} from "@/lib/integrations";
import { getMeUserId } from "@/lib/meProfile";

/**
 * CalendarIntegration Component
 *
 * Third step in the onboarding flow.
 * Allows users to connect their Google or Outlook calendar (optional).
 * Calendar data is stored locally in onboardingService without making API calls.
 *
 * @param {Object} props
 * @param {Function} props.onComplete - Callback function when calendar integration is complete (data stored locally)
 * @param {Function} props.onSkip - Callback to skip calendar connection
 * @param {Function} props.onBack - Callback to go back to previous step
 * @param {boolean} props.loading - Loading state from parent
 * @param {Object} props.initialData - Pre-filled calendar data if available
 */
export default function CalendarIntegration({
  onComplete,
  onSkip,
  onBack,
  loading = false,
  initialData = {},
}) {
  const { data: session } = useSession();
  const [workspace, setWorkspace] = useState(null);
  const [connectedProviders, setConnectedProviders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);

  useEffect(() => {
    loadWorkspaceData();
    // Check for OAuth callback
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get("code");
    const provider = urlParams.get("provider") || urlParams.get("state");

    if (code && provider) {
      handleOAuthCallback(code, provider);
      // Clean up URL parameters after processing
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  /**
   * Load workspace and calendar status
   */
  const loadWorkspaceData = async () => {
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
          console.log("Calendar status not available");
          setConnectedProviders([]);
        }
      }
    } catch (err) {
      console.error("Failed to load workspace data:", err);
      setError(err.message || "Failed to load workspace data");
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Handle OAuth callback after user authorizes calendar access
   * Stores calendar data in onboarding service (LOCAL STORAGE)
   */
  const handleOAuthCallback = async (code, provider) => {
    setIsConnecting(true);
    try {
      // For now, we'll store the provider info locally
      // In a real scenario, you might need to exchange the code for a token
      const calendarData = {
        provider,
        code,
        workspaceId: workspace?.id,
        connectedAt: new Date().toISOString(),
      };

      // Store calendar data in onboarding service (NO API CALL YET)
      await onboardingService.submitCalendarStep(calendarData);

      // Update local state for UI
      setConnectedProviders([...connectedProviders, { provider }]);
      setError("");
    } catch (err) {
      setError(err.message || "Failed to connect calendar");
    } finally {
      setIsConnecting(false);
    }
  };

  /**
   * Initiate calendar connection OAuth flow
   */
  const handleConnect = async (provider) => {
    // Check if workspace exists
    if (!workspace?.id) {
      setError(
        "Workspace not found. Please complete the previous steps first."
      );
      return;
    }

    setIsConnecting(true);
    setError("");

    try {
      // Redirect back to the onboarding page after OAuth callback
      // We removed the query param to ensure exact match with registered URIs in Google Console
      const redirectUri = `${window.location.origin}/onboarding`;
      const response = await integrationsClient.startOAuthConnect(
        workspace.id,
        "google-calendar",
        {
          provider: "google",
          redirect_uri: redirectUri,
        },
      );

      if (response.auth_url) {
        storeOAuthSession("google-calendar", workspace.id);
        window.location.href = response.auth_url;
      }
    } catch (err) {
      setError(err.message || "Failed to initiate calendar connection");
      setIsConnecting(false);
    }
  };

  /**
   * Handle continue button
   * Stores calendar data in onboarding service and proceeds to next step
   */
  const handleContinue = async () => {
    try {
      // Store calendar data locally (NO API CALL)
      const calendarData =
        connectedProviders.length > 0
          ? {
              connectedProviders: connectedProviders.map((p) => p.provider),
              isConnected: true,
            }
          : null;

      if (calendarData) {
        await onboardingService.submitCalendarStep(calendarData);
      }

      // Call parent callback to proceed to next step
      await onComplete(calendarData || {});
    } catch (error) {
      setError(error.message || "Failed to save calendar data");
    }
  };

  // Check connection status
  const isGoogleConnected = connectedProviders.some(
    (p) => p.provider === "google"
  );
  const isMicrosoftConnected = connectedProviders.some(
    (p) => p.provider === "microsoft"
  );
  const hasAnyConnection = isGoogleConnected || isMicrosoftConnected;

  return (
    <div className="bg-white flex gap-10 items-center justify-center min-h-screen" style={{ alignItems: 'flex-start' }}>
      {/* Left Side - Branding & Info */}
      <div className="flex-1 flex flex-col gap-8 min-w-[390px] p-5">
        <div 
          className="flex flex-col gap-8 items-start justify-end overflow-hidden pl-8 pt-8 rounded-2xl min-h-[600px]"
          style={{
            background: 'linear-gradient(180deg, #F7EAD3 -88.58%, rgba(247, 234, 211, 0.00) 100%)'
          }}
        >
          {/* Logo */}
          <div className="flex gap-1 items-center px-2 py-1 rounded-lg">
            <div className="relative w-[186px] h-auto flex items-center justify-center">
              <img
                src="/images/pana-space.svg"
                alt="pana.space Logo"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          {/* Preview Image */}
          <div className="flex flex-col items-start rounded-[32px] w-full">
            <div className="h-[500px] relative w-full overflow-hidden">
              <img
                src="/images/calendar-integration.png"
                alt="Calendar Integration Dashboard Preview"
                className="w-full h-auto object-fill"
              />
            </div>
          </div>
        </div>

        {/* Step Info - Outside Gradient */}
        <div className="flex flex-col gap-8 w-full">
          <div className="flex flex-col gap-2 w-full">
            <div className="flex flex-col gap-0 px-0 py-2 w-full">
              <p className="font-medium text-[#4a4a4a] text-base leading-[1.25]">
                Step - 4
              </p>
            </div>
            <div className="flex flex-col gap-3 w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Connect Your Calendar
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                Sync your events and never miss a meeting.
              </p>
            </div>
          </div>

          {/* Stepper */}
          <div className="flex gap-3 items-center justify-center w-full">
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#ff5400] h-1.5 rounded-2xl" />
            <div className="flex-1 bg-[#b2b2b2] h-1.5 rounded-2xl" />
          </div>
        </div>
      </div>

      {/* Right Side - Form */}
      <div className="flex-1 flex flex-col items-start min-w-[390px] py-8 rounded-2xl overflow-y-auto">
        <div className="flex flex-col gap-8 items-start w-full px-12 h-full justify-between">
          {/* Form Content */}
          <div className="flex flex-col gap-8 items-start w-full">
            {/* Form Header */}
            <div className="flex flex-col gap-3 w-full">
              <h2 className="font-medium text-[#1a1a1a] text-2xl leading-[1.25]">
                Calendar Integration
              </h2>
              <p className="font-normal text-[#4a4a4a] text-sm leading-[1.25]">
                Connect Google Calendar or Microsoft Outlook to automatically sync
                your events.
              </p>
            </div>

            {/* Form Content */}
            <div className="flex flex-col gap-4 w-full">
            {isLoading ? (
              <SectionLoader />
            ) : (
              <div className="flex flex-col gap-4 w-full">
                {/* Workspace Warning */}
                {!workspace && (
                  <div className="rounded-lg border border-yellow-200 bg-yellow-50 px-3 py-2 text-sm text-yellow-800">
                    ⚠️ Calendar connection will be available after workspace
                    setup is complete. You can skip this step and connect later.
                  </div>
                )}

                {/* Error Message */}
                {error && (
                  <div className="rounded-lg border border-[#f60e0e]/40 bg-[#f60e0e]/10 px-3 py-2 text-sm text-[#f60e0e]">
                    {error}
                  </div>
                )}

                {/* Success Message */}
                {hasAnyConnection && (
                  <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
                    ✓ Calendar connected successfully!
                  </div>
                )}

                {/* Google Calendar Card */}
                <div className="border-2 border-[#e5e7eb] transition-all hover:border-[#ff5400] rounded-lg p-6">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-white shadow-sm">
                        <svg className="h-6 w-6" viewBox="0 0 24 24">
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                          />
                        </svg>
                      </div>
                      <div>
                        <h3 className="font-semibold text-gray-900">
                          Google Calendar
                        </h3>
                        <p className="text-sm text-gray-500">
                          {isGoogleConnected
                            ? "Connected and syncing"
                            : "Connect to sync your Google events"}
                        </p>
                      </div>
                    </div>
                    {isGoogleConnected ? (
                      <div className="flex items-center gap-2 rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-700">
                        <svg
                          className="h-4 w-4"
                          fill="currentColor"
                          viewBox="0 0 20 20"
                        >
                          <path
                            fillRule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                        Connected
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleConnect("google")}
                        disabled={!workspace || isConnecting || loading}
                        className="border border-[#e5e7eb] bg-white px-4 py-2 rounded-lg text-sm font-medium text-[#1a1a1a] hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isConnecting ? "Connecting..." : "Connect"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Microsoft Outlook Card */}
                <div className="border-2 border-[#e5e7eb] transition-all hover:border-[#ff5400] rounded-lg p-6">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-white shadow-sm">
                        <svg className="h-6 w-6" viewBox="0 0 24 24">
                          <path
                            fill="#0078D4"
                            d="M23 5.5V18c0 .83-.67 1.5-1.5 1.5h-19C1.67 19.5 1 18.83 1 18V5.5C1 4.67 1.67 4 2.5 4h19c.83 0 1.5.67 1.5 1.5z"
                          />
                          <path
                            fill="#FFF"
                            d="M12 6.5c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6-2.69-6-6-6zm0 10.5c-2.48 0-4.5-2.02-4.5-4.5S9.52 8 12 8s4.5 2.02 4.5 4.5-2.02 4.5-4.5 4.5z"
                          />
                          <path
                            fill="#FFF"
                            d="M12 9.5c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"
                          />
                        </svg>
                      </div>
                      <div>
                        <h3 className="font-semibold text-gray-900">
                          Microsoft Outlook
                        </h3>
                        <p className="text-sm text-gray-500">
                          {isMicrosoftConnected
                            ? "Connected and syncing"
                            : "Connect to sync your Outlook events"}
                        </p>
                      </div>
                    </div>
                    {isMicrosoftConnected ? (
                      <div className="flex items-center gap-2 rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-700">
                        <svg
                          className="h-4 w-4"
                          fill="currentColor"
                          viewBox="0 0 20 20"
                        >
                          <path
                            fillRule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                        Connected
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleConnect("microsoft")}
                        disabled={!workspace || isConnecting || loading}
                        className="border border-[#e5e7eb] bg-white px-4 py-2 rounded-lg text-sm font-medium text-[#1a1a1a] hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isConnecting ? "Connecting..." : "Connect"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Info Box */}
                <div className="rounded-lg bg-orange-50 p-4">
                  <div className="flex gap-3">
                    <svg
                      className="h-5 w-5 flex-shrink-0 text-[#ff5400]"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path
                        fillRule="evenodd"
                        d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <div className="text-sm text-[#1a1a1a]">
                      <p className="font-medium">
                        You can connect both calendars
                      </p>
                      <p className="mt-1 text-[#4a4a4a]">
                        Events from both Google and Outlook will be synced to
                        your workspace.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-4 items-center justify-between w-full">
            <button
              type="button"
              onClick={onBack}
              disabled={isConnecting || loading}
              className="border border-[#e5e7eb] bg-white flex gap-1 items-center justify-center px-4 py-3 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              <ChevronLeft className="w-4 h-4 text-[#1a1a1a]" />
              <span className="font-medium text-[#1a1a1a] text-sm">Back</span>
            </button>
            <div className="flex gap-3 flex-1 justify-end">
              {onSkip && (
                <button
                  type="button"
                  onClick={onSkip}
                  disabled={isConnecting || loading}
                  className="border border-[#e5e7eb] bg-white px-4 py-3 rounded-lg text-sm font-medium text-[#1a1a1a] hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Skip for now
                </button>
              )}
              <button
                type="button"
                onClick={handleContinue}
                disabled={isConnecting || loading}
                className="bg-[#ff5400] flex gap-1 items-center justify-center px-4 py-3 rounded-lg hover:bg-[#e64d00] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                <span className="font-medium text-white text-sm pl-2">
                  {isConnecting || loading ? "Processing..." : "Continue"}
                </span>
                <ChevronRight className="w-4 h-4 text-white" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
