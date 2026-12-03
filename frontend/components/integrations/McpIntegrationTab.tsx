import React, { useState } from "react";
import useSWR from "swr";
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SettingsUnderlineTabs } from "@/components/settings/settings-entity-ui";
import AiPromptLibrary, { PROMPTS_DATA } from "./AiPromptLibrary";
import { ChatGPTIcon, ClaudeIcon } from "./mcp-client-icons";

export { ChatGPTIcon, ClaudeIcon };

interface McpIntegrationTabProps {
  workspaceId: string;
}

const cardClass = "rounded-xl border border-gray-200 bg-white";
const codeClass = "rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-xs text-gray-700";

function CopyButton({ value, label }: { value: string; label: string }) {
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success(`${label} copied to clipboard`);
        } catch {
          toast.error(`Failed to copy ${label}`);
        }
      }}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900"
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
    >
      <Copy className="h-4 w-4" />
    </button>
  );
}

function CopyField({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 py-1 pl-3 pr-1">
      <span className="min-w-0 flex-1 truncate font-mono text-sm text-gray-700">{value}</span>
      <CopyButton value={value} label={label} />
    </div>
  );
}

function Step({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-medium text-gray-700">
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5 text-sm text-gray-700">{children}</div>
    </li>
  );
}

function ClientStatus({ name, connected }: { name: string; connected: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700">
      <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-emerald-500" : "bg-gray-300")} />
      {name}
      <span className="font-normal text-gray-500">{connected ? "Connected" : "Not connected"}</span>
    </span>
  );
}

function ClientCard({
  icon,
  name,
  connection,
  docsHref,
  expanded,
  onToggle,
  children,
}: {
  icon: React.ReactNode;
  name: string;
  connection: { connected?: boolean; last_active?: string; last_tool?: string } | undefined;
  docsHref: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const connected = Boolean(connection?.connected);
  const lastActive = connection?.last_active
    ? new Date(connection.last_active).toLocaleString([], {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;

  return (
    <div className={cardClass}>
      <div className="flex items-center justify-between gap-3 p-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-100 bg-white">
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-semibold leading-none text-gray-900">{name}</h3>
              {connected ? (
                <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-500" aria-label="Connected" />
              ) : null}
            </div>
            <p className="mt-1.5 truncate text-xs text-gray-500">
              {connected
                ? `Connected${lastActive ? ` · last used ${lastActive}` : ""}${
                    connection?.last_tool ? ` · ${connection.last_tool}` : ""
                  }`
                : "Not connected"}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <a
            href={docsHref}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 rounded-md px-2 py-1 text-sm text-gray-500 hover:bg-gray-50 hover:text-gray-900 sm:inline-flex"
          >
            Docs
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-label={expanded ? `Hide ${name} setup` : `Show ${name} setup`}
            className="flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>
      {expanded ? <div className="border-t border-gray-100 p-5">{children}</div> : null}
    </div>
  );
}

const PROD_MCP_URL =
  "https://mcp-server-production-685a7146.up.railway.app/mcp-yisPJusJV_H0rDzfckYPENSXVRp_LjYh";
const STAGING_MCP_URL =
  "https://mcp-server-production-8602.up.railway.app/mcp-yisPJusJV_H0rDzfckYPENSXVRp_LjYh";

export default function McpIntegrationTab({ workspaceId }: McpIntegrationTabProps) {
  const [activeSubTab, setActiveSubTab] = useState<"library" | "setup">("library");
  const [claudeMode, setClaudeMode] = useState<"desktop" | "web">("web");
  const [claudeExpanded, setClaudeExpanded] = useState(true);
  const [chatgptExpanded, setChatgptExpanded] = useState(true);
  const [generatingToken, setGeneratingToken] = useState(false);

  // Poll status every 8 seconds for live connection status
  const { data, mutate } = useSWR(
    workspaceId ? `/v1/${workspaceId}/integrations/mcp/status/` : null,
    (url: string) => apiClient.get(url),
    { refreshInterval: 8000 }
  );

  const tokenData = data?.token;
  const tokenValue = tokenData?.raw_token || tokenData?.display_token || "pat_7db4cbd6...";
  const daysLeft = tokenData?.days_left ?? 90;
  const serverUrl = React.useMemo(() => {
    // If explicitly configured via frontend environment variable, use it
    if (process.env.NEXT_PUBLIC_MCP_SERVER_URL) {
      return process.env.NEXT_PUBLIC_MCP_SERVER_URL;
    }
    // If backend returned a configured public MCP server URL, use it directly (mapping legacy URLs if cached)
    if (data?.server_url) {
      if (data.server_url.includes("events.pana.space") || data.server_url.includes("olai.pana.space")) {
        return PROD_MCP_URL;
      }
      if (data.server_url.includes("mathiverse.gridapps.in")) {
        return STAGING_MCP_URL;
      }
      return data.server_url;
    }
    if (typeof window !== "undefined") {
      const host = window.location.hostname.toLowerCase();
      if (host.includes("events.pana.space") || host.includes("olai.pana.space")) {
        return PROD_MCP_URL;
      }
      if (
        host.includes("gridapps.in") ||
        host.includes("mathiverse.gridapps.in") ||
        host.includes("vercel.app") ||
        host.includes("railway.app")
      ) {
        return STAGING_MCP_URL;
      }
    }
    return "http://127.0.0.1:8080/mcp";
  }, [data?.server_url]);

  const personalServerUrl = React.useMemo(() => {
    const base = serverUrl.replace(/\/+$/, "");
    if (!tokenValue) return base;
    const separator = base.includes("?") ? "&" : "?";
    return `${base}${separator}token=${tokenValue}`;
  }, [serverUrl, tokenValue]);
  const authHeader = `Bearer ${tokenValue}`;

  const claudeConn = data?.connections?.claude;
  const chatgptConn = data?.connections?.chatgpt;

  const desktopConfig = JSON.stringify(
    {
      mcpServers: {
        "event-management": {
          command: "python",
          args: ["server.py"],
          env: {
            WORKSPACE_ACCESS_TOKEN: tokenValue,
            WORKSPACE_ID: workspaceId,
          },
        },
      },
    },
    null,
    2
  );

  const handleGenerateNewToken = async () => {
    try {
      setGeneratingToken(true);
      const res = await apiClient.post(`/v1/${workspaceId}/integrations/mcp/generate-token/`, {
        name: "Claude & ChatGPT MCP Integration",
      });
      if (res?.raw_token) {
        toast.success("New 90-day workspace token generated");
        void mutate();
      }
    } catch (err) {
      toast.error("Failed to generate token");
    } finally {
      setGeneratingToken(false);
    }
  };

  return (
    <div className="pb-8">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-gray-900">MCP</h2>
          <p className="mt-1 text-sm text-gray-500">
            Connect Claude or ChatGPT to Pana Outbound to ask about your prospects, campaigns and pipeline.{" "}
            <a
              href="https://modelcontextprotocol.io"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-orange-600 hover:underline"
            >
              What is MCP?
              <ExternalLink className="h-3 w-3" />
            </a>
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <ClientStatus name="Claude" connected={Boolean(claudeConn?.connected)} />
          <ClientStatus name="ChatGPT" connected={Boolean(chatgptConn?.connected)} />
        </div>
      </div>

      <SettingsUnderlineTabs
        ariaLabel="MCP sections"
        activeId={activeSubTab}
        onChange={setActiveSubTab}
        tabs={[
          {
            id: "library",
            label: (
              <>
                Prompt library
                <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium tabular-nums text-gray-500">
                  {PROMPTS_DATA.length}
                </span>
              </>
            ),
          },
          { id: "setup", label: "Connect Claude & ChatGPT" },
        ]}
      />

      {activeSubTab === "library" ? (
        <AiPromptLibrary onOpenSetup={() => setActiveSubTab("setup")} />
      ) : (
        <div className="space-y-4">
          {/* Workspace access token card - hidden per request, kept in code for reference
          <div className={cn(cardClass, "p-5")}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">Workspace access token</h3>
                <p className="mt-1 text-sm text-gray-500">
                  Claude and ChatGPT use this token to read your workspace. Expires in {daysLeft} days.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-lg"
                onClick={handleGenerateNewToken}
                disabled={generatingToken}
              >
                <RefreshCw className={cn("h-3.5 w-3.5", generatingToken && "animate-spin")} />
                New token
              </Button>
            </div>
            <div className="mt-4">
              <CopyField value={tokenValue} label="Workspace token" />
            </div>
          </div>
          */}

          <ClientCard
            icon={<ClaudeIcon className="h-6 w-6" />}
            name="Claude"
            connection={claudeConn}
            docsHref="https://docs.anthropic.com/en/docs/agents-and-tools/mcp"
            expanded={claudeExpanded}
            onToggle={() => setClaudeExpanded((prev) => !prev)}
          >
            {/* Claude app mode switcher - hidden per user request, kept in code for reference
            <div className="mb-5 inline-flex rounded-lg bg-gray-100 p-0.5" role="tablist" aria-label="Claude app">
              {(
                [
                  ["web", "Claude web"],
                  ["desktop", "Claude Desktop"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={claudeMode === mode}
                  onClick={() => setClaudeMode(mode)}
                  className={cn(
                    "rounded-md px-3 py-1 text-sm font-medium transition-colors",
                    claudeMode === mode
                      ? "bg-white text-gray-900 shadow-sm"
                      : "text-gray-600 hover:text-gray-900"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            */}

            <ol className="space-y-4">
              <Step number={1}>
                <p>
                  In <span className="font-medium text-gray-900">Claude</span>, open{" "}
                  <span className="font-medium text-gray-900">Plugins</span> from the left sidebar (or go to{" "}
                  <span className="font-medium text-gray-900">Settings</span>).
                </p>
              </Step>
              <Step number={2}>
                <p>
                  Click the <span className="font-medium text-gray-900">Add</span> dropdown button in the top right and select{" "}
                  <span className="font-medium text-gray-900">Add custom connector</span>.
                </p>
              </Step>
              <Step number={3}>
                <p>
                  In the modal, enter a <span className="font-medium text-gray-900">Name</span> (e.g.{" "}
                  <code className={codeClass}>Pana Outbound</code>) and paste your personal connector URL into{" "}
                  <span className="font-medium text-gray-900">MCP server URL</span>:
                </p>
                <CopyField value={personalServerUrl} label="Connector URL" />
              </Step>
              <Step number={4}>
                <p>
                  Click <span className="font-medium text-gray-900">Continue</span>. Claude will verify the connector and load your workspace tools.
                </p>
              </Step>
            </ol>

            {/* Claude Desktop setup instructions - hidden per user request, kept in code for reference
            <ol className="mt-6 space-y-4">
              <Step number={1}>
                <p>
                  Open your Claude Desktop config file:{" "}
                  <code className={codeClass}>%APPDATA%\Claude\claude_desktop_config.json</code>
                </p>
              </Step>
              <Step number={2}>
                <p>
                  Add <code className={codeClass}>event-management</code> to{" "}
                  <code className={codeClass}>mcpServers</code>:
                </p>
                <div className="relative rounded-lg border border-gray-200 bg-gray-50">
                  <div className="absolute right-1 top-1">
                    <CopyButton value={desktopConfig} label="Claude Desktop config" />
                  </div>
                  <pre className="overflow-x-auto p-3 pr-10 font-mono text-xs leading-relaxed text-gray-800">
                    {desktopConfig}
                  </pre>
                </div>
              </Step>
              <Step number={3}>
                <p>
                  Restart <span className="font-medium text-gray-900">Claude Desktop</span> to load the Pana
                  Events tools.
                </p>
              </Step>
            </ol>
            */}
          </ClientCard>

          <ClientCard
            icon={<ChatGPTIcon className="h-6 w-6" />}
            name="ChatGPT"
            connection={chatgptConn}
            docsHref="https://platform.openai.com/docs/guides/model-context-protocol"
            expanded={chatgptExpanded}
            onToggle={() => setChatgptExpanded((prev) => !prev)}
          >
            <ol className="space-y-4">
              <Step number={1}>
                <p>
                  In <span className="font-medium text-gray-900">ChatGPT</span>, open{" "}
                  <span className="font-medium text-gray-900">Plugins</span> from the left sidebar (or go to{" "}
                  <span className="font-medium text-gray-900">Settings → Integrations → Plugins</span> and click{" "}
                  <span className="font-medium text-gray-900">Browse directory</span>).
                </p>
              </Step>
              <Step number={2}>
                <p>
                  Click the <span className="font-medium text-gray-900">Add</span> dropdown button in the top right and select{" "}
                  <span className="font-medium text-gray-900">Add custom MCP server</span>.
                </p>
              </Step>
              <Step number={3}>
                <p>
                  In the modal, enter a <span className="font-medium text-gray-900">Name</span> (e.g.{" "}
                  <code className={codeClass}>Pana Outbound</code>), select{" "}
                  <span className="font-medium text-gray-900">Server URL</span> under Connection, and paste your connector URL:
                </p>
                <CopyField value={personalServerUrl} label="Connector URL" />
              </Step>
              <Step number={4}>
                <p>
                  Under <span className="font-medium text-gray-900">Authentication</span>, select{" "}
                  <span className="font-medium text-gray-900">No authentication</span> (your workspace token is already embedded in the connector URL above).
                </p>
                {/* Bearer token field - hidden per request, kept in code for reference
                <CopyField value={authHeader} label="Authorization header" />
                */}
              </Step>
            </ol>
          </ClientCard>
        </div>
      )}
    </div>
  );
}
