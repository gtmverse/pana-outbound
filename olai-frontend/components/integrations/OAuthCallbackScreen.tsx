import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  assertFrontendOAuthProvider,
  backendApiRoot,
  frontendOAuthRedirectUri,
  integrationsClient,
} from "@/lib/integrations/client";
import { isFrontendOAuthProvider } from "@/lib/integrations/constants";
import {
  clearOAuthSession,
  readOAuthWorkspaceId,
} from "@/lib/integrations/session";
import { workspacePath } from "@/lib/workspacePath";
import { PageLoader } from "@/components/ui/loader";

type Props = {
  providerKey?: string;
};

const PROVIDER_LABELS: Record<string, string> = {
  hubspot: "HubSpot",
  attio: "Attio",
  pipedrive: "Pipedrive",
  salesforce: "Salesforce",
  "google-calendar": "Google Calendar",
  slack: "Slack",
  "zoho-crm": "Zoho CRM",
  "microsoft-dynamics-365": "Microsoft Dynamics 365",
  teams: "Microsoft Teams",
  "microsoft-calendar": "Microsoft Calendar",
};

function resolveProviderKey(
  propKey: string | undefined,
  queryProvider: string | string[] | undefined,
): string | null {
  const fromQuery = Array.isArray(queryProvider) ? queryProvider[0] : queryProvider;
  const fromSession =
    typeof window !== "undefined"
      ? sessionStorage.getItem("integration_oauth_provider")
      : null;
  const key = (propKey || fromQuery || fromSession || "").trim();
  return key || null;
}

export default function OAuthCallbackScreen({ providerKey }: Props) {
  const router = useRouter();
  const [label, setLabel] = useState("integration");

  useEffect(() => {
    const handleCallback = async () => {
      console.log("router.query in callback:", router.query);
      const resolvedKey = resolveProviderKey(providerKey, router.query.provider);
      console.log("resolved providerKey:", resolvedKey, "from prop:", providerKey, "from query:", router.query.provider);
      if (resolvedKey) {
        setLabel(PROVIDER_LABELS[resolvedKey] || resolvedKey);
      }
      if (!resolvedKey || !isFrontendOAuthProvider(resolvedKey)) {
        router.push("/");
        return;
      }

      const provider = assertFrontendOAuthProvider(resolvedKey);
      const { code, state, error, error_description: errorDescription } = router.query;
      const workspaceId = readOAuthWorkspaceId(provider);

      const integrationsPath = workspaceId
        ? workspacePath(workspaceId, "/settings/integrations")
        : "/";
      const queryKey =
        provider === "google-calendar" ? "google_calendar" : provider;

      const oauthFailureMessage = (() => {
        const desc = Array.isArray(errorDescription)
          ? errorDescription[0]
          : errorDescription;
        if (typeof desc === "string" && desc.trim()) {
          return decodeURIComponent(desc.replace(/\+/g, " "));
        }
        const codeStr = Array.isArray(error) ? error[0] : error;
        if (codeStr === "OAUTH_APP_BLOCKED") {
          return "Salesforce blocked this app. Your Salesforce admin must install or unblock it under Setup → Connected Apps OAuth Usage.";
        }
        if (typeof codeStr === "string" && codeStr.trim()) {
          return `Salesforce authorization failed (${codeStr}).`;
        }
        return "";
      })();

      if (error || !code || typeof code !== "string") {
        clearOAuthSession(provider);
        const errorQuery = oauthFailureMessage
          ? `&${queryKey}_error=${encodeURIComponent(oauthFailureMessage)}`
          : "";
        router.push(`${integrationsPath}?${queryKey}=error${errorQuery}`);
        return;
      }

      if (!workspaceId) {
        router.push("/");
        return;
      }

      try {
        const redirectUri = frontendOAuthRedirectUri(provider);
        const body: Record<string, unknown> = {
          code,
          state: typeof state === "string" ? state : "",
          redirect_uri: redirectUri,
        };

        if (provider === "google-calendar") {
          body.provider = "google";
        }
        if (provider === "microsoft-calendar") {
          body.provider = "microsoft";
        }
        if (provider === "salesforce") {
          body.webhook_base_url = backendApiRoot();
        }

        if (provider === "microsoft-dynamics-365") {
          body.resource_url = sessionStorage.getItem("dynamics_resource_url") || "";
        }

        await integrationsClient.completeOAuthCallback(workspaceId, provider, body);
        clearOAuthSession(provider);
        router.push(`${integrationsPath}?${queryKey}=connected`);
      } catch (err) {
        clearOAuthSession(provider);
        const message =
          err?.details?.error ||
          err?.message ||
          `Failed to connect ${PROVIDER_LABELS[provider] || provider}.`;
        router.push(
          `${integrationsPath}?${queryKey}=error&${queryKey}_error=${encodeURIComponent(message)}`,
        );
      }
    };

    if (router.isReady) {
      handleCallback();
    }
  }, [providerKey, router, router.isReady, router.query]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <PageLoader />
        <h2 className="text-xl font-semibold text-gray-900 mb-2">
          Connecting {label}...
        </h2>
        <p className="text-gray-600">
          Please wait while we complete the connection.
        </p>
      </div>
    </div>
  );
}
