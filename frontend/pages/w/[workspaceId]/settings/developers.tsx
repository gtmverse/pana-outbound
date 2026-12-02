// @ts-nocheck
import { useCallback, useMemo, useState } from "react";
import useSWR from "swr";
import {
  Key,
  Webhook,
  Plus,
  Copy,
  Eye,
  EyeOff,
  MoreVertical,
  Trash2,
  X,
  MessageSquare,
} from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionLoader } from "@/components/ui/loader";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import apiClient from "@/lib/apiClient";
import toast from "react-hot-toast";
import { cn } from "@/lib/utils";
import {
  SettingsEntityPageHeader,
  SettingsPrimaryButton,
  FieldLabel,
  SettingsPillTabs,
} from "@/components/settings/settings-entity-ui";
import { UserAvatar } from "@/components/ui/user-avatar";

const DEV_TABS = [
  { id: "tokens", label: "Access tokens", icon: Key },
  { id: "webhooks", label: "Webhooks", icon: Webhook },
];

function CopyButton({ value, successMessage = "Copied to clipboard" }) {
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value);
        toast.success(successMessage);
      }}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900"
      aria-label="Copy"
    >
      <Copy className="h-4 w-4" />
    </button>
  );
}

function EmptyState({ icon: Icon, title, description, actionLabel, onAction }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-gray-50">
        <Icon className="h-7 w-7 text-gray-300" strokeWidth={1.5} />
      </div>
      <p className="text-base font-semibold text-gray-900">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-gray-500">{description}</p>
      {actionLabel ? (
        <SettingsPrimaryButton className="mt-6" onClick={onAction}>
          <Plus className="h-4 w-4" />
          {actionLabel}
        </SettingsPrimaryButton>
      ) : null}
    </div>
  );
}

function AccessTokensPanel({ workspaceId }) {
  const tokensKey = workspaceId ? `developer-tokens-${workspaceId}` : null;
  const { data: tokens, isLoading, mutate } = useSWR(
    tokensKey,
    () => apiClient.getDeveloperAccessTokens(workspaceId),
  );

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [revealed, setRevealed] = useState({});
  const [createdTokens, setCreatedTokens] = useState({});

  const list = Array.isArray(tokens) ? tokens : [];

  const handleCreate = useCallback(async () => {
    const trimmed = name.trim();
    if (!trimmed || !workspaceId) return;
    setSaving(true);
    try {
      const created = await apiClient.createDeveloperAccessToken(workspaceId, {
        name: trimmed,
      });
      if (created?.token && created?.id != null) {
        const tokenId = String(created.id);
        setCreatedTokens((prev) => ({
          ...prev,
          [tokenId]: created.token,
        }));
        setRevealed((prev) => ({ ...prev, [tokenId]: true }));
      }
      setName("");
      setCreating(false);
      await mutate();
      toast.success("Access token created");
    } catch (e) {
      toast.error(e?.message || "Failed to create access token");
    } finally {
      setSaving(false);
    }
  }, [name, workspaceId, mutate]);

  const handleDelete = useCallback(
    async (id) => {
      if (!workspaceId) return;
      try {
        await apiClient.deleteDeveloperAccessToken(workspaceId, id);
        setCreatedTokens((prev) => {
          const next = { ...prev };
          delete next[String(id)];
          return next;
        });
        await mutate();
        toast.success("Access token removed");
      } catch (e) {
        toast.error(e?.message || "Failed to delete access token");
      }
    },
    [workspaceId, mutate],
  );

  if (isLoading) {
    return <SectionLoader className="py-12" />;
  }

  if (!list.length && !creating) {
    return (
      <EmptyState
        icon={Key}
        title="No access token"
        description="You don't have any access tokens yet."
        actionLabel="Create access token"
        onAction={() => setCreating(true)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-gray-900">
            Access tokens
          </h2>
          <p className="mt-0.5 text-sm text-gray-500">
            View and create access tokens for your workspace
          </p>
        </div>
        <SettingsPrimaryButton onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          New access token
        </SettingsPrimaryButton>
      </div>

      {creating ? (
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-900">
              New access token
            </p>
            <button
              type="button"
              onClick={() => {
                setCreating(false);
                setName("");
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <FieldLabel htmlFor="token-name">Name</FieldLabel>
          <Input
            id="token-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Production integration"
            className="h-10 rounded-lg border-gray-200"
            autoFocus
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setCreating(false);
                setName("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleCreate}
              disabled={!name.trim() || saving}
            >
              {saving ? "Creating…" : "Create token"}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="space-y-3">
        {list.map((item) => {
          const tokenId = String(item.id);
          const fullToken = createdTokens[tokenId];
          const show = revealed[tokenId];
          const maskedText = "•".repeat(24);
          const prefixDisplay = `${item.token_prefix}…`;
          const visibleText = show
            ? fullToken || prefixDisplay
            : maskedText;
          const copyValue = fullToken || item.token_prefix || "";
          const copyMessage = fullToken
            ? "Copied to clipboard"
            : "Copied token prefix. Full token is only shown once at creation.";

          return (
            <div
              key={item.id}
              className="rounded-xl border border-gray-200 bg-white p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-gray-900">{item.name}</p>
                  {item.created_by_name ? (
                    <div className="mt-1 flex items-center gap-1.5">
                      <UserAvatar
                        name={item.created_by_name}
                        email={item.created_by_email}
                        src={item.created_by_avatar}
                        size="xs"
                      />
                      <p className="text-xs text-gray-500">
                        Created by {item.created_by_name}
                      </p>
                    </div>
                  ) : null}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
                      aria-label="Actions"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      className="text-red-600 focus:text-red-600"
                      onClick={() => handleDelete(item.id)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete token
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-sm text-gray-700">
                    {visibleText}
                  </span>
                  <CopyButton value={copyValue} successMessage={copyMessage} />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setRevealed((prev) => ({
                      ...prev,
                      [tokenId]: !prev[tokenId],
                    }))
                  }
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50"
                  aria-label={show ? "Hide token" : "Show token"}
                >
                  {show ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WebhooksPanel({ workspaceId }) {
  const webhooksKey = workspaceId ? `developer-webhooks-${workspaceId}` : null;
  const eventsKey = workspaceId ? `developer-webhook-events-${workspaceId}` : null;

  const { data: webhooks, isLoading, mutate } = useSWR(
    webhooksKey,
    () => apiClient.getDeveloperWebhooks(workspaceId),
  );
  const { data: eventTypes } = useSWR(eventsKey, () =>
    apiClient.getDeveloperWebhookEvents(workspaceId),
  );

  const [creating, setCreating] = useState(false);
  const [url, setUrl] = useState("");
  const [selectedEvents, setSelectedEvents] = useState([]);
  const [eventSearch, setEventSearch] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const list = Array.isArray(webhooks) ? webhooks : [];
  const availableEvents = useMemo(() => {
    if (!Array.isArray(eventTypes)) return [];
    return eventTypes.map((e) => e.id);
  }, [eventTypes]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    const source = availableEvents.length
      ? availableEvents
      : [
          "lead.created",
          "lead.updated",
          "event.updated",
          "demo_booking.updated",
          "expense.submitted",
          "task.assigned",
        ];
    if (!q) return source;
    return source.filter((e) => e.includes(q));
  }, [eventSearch, availableEvents]);

  function toggleEvent(event) {
    setSelectedEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event],
    );
    setError("");
  }

  const handleSave = useCallback(async () => {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError("Target URL is required.");
      return;
    }
    if (!selectedEvents.length) {
      setError("Must have at least one event.");
      return;
    }
    if (!workspaceId) return;
    setSaving(true);
    setError("");
    try {
      await apiClient.createDeveloperWebhook(workspaceId, {
        target_url: trimmedUrl,
        events: selectedEvents,
      });
      setUrl("");
      setSelectedEvents([]);
      setEventSearch("");
      setCreating(false);
      await mutate();
      toast.success("Webhook saved");
    } catch (e) {
      const msg = e?.message || "Failed to save webhook";
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }, [url, selectedEvents, workspaceId, mutate]);

  const handleDelete = useCallback(
    async (id) => {
      if (!workspaceId) return;
      try {
        await apiClient.deleteDeveloperWebhook(workspaceId, id);
        await mutate();
        toast.success("Webhook removed");
      } catch (e) {
        toast.error(e?.message || "Failed to remove webhook");
      }
    },
    [workspaceId, mutate],
  );

  if (isLoading) {
    return <SectionLoader className="py-12" />;
  }

  if (!list.length && !creating) {
    return (
      <EmptyState
        icon={Webhook}
        title="No webhooks"
        description="Configure webhooks and webhook events."
        actionLabel="Create webhook"
        onAction={() => setCreating(true)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Webhooks</h2>
          <p className="mt-0.5 text-sm text-gray-500">
            Configure webhooks and webhook events
          </p>
        </div>
        <SettingsPrimaryButton onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          New webhook
        </SettingsPrimaryButton>
      </div>

      {creating ? (
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-900">New webhook</p>
            <button
              type="button"
              onClick={() => {
                setCreating(false);
                setUrl("");
                setSelectedEvents([]);
                setError("");
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-4">
            <div>
              <FieldLabel htmlFor="webhook-url">Target URL</FieldLabel>
              <Input
                id="webhook-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/webhook"
                className="h-10 rounded-lg border-gray-200"
              />
            </div>
            <div>
              <FieldLabel htmlFor="webhook-events">Events</FieldLabel>
              <Input
                id="webhook-events"
                value={eventSearch}
                onChange={(e) => setEventSearch(e.target.value)}
                placeholder="Search events"
                className="mb-2 h-10 rounded-lg border-gray-200"
              />
              <div className="max-h-44 overflow-y-auto rounded-lg border border-gray-200">
                {filteredEvents.map((event) => (
                  <button
                    key={event}
                    type="button"
                    onClick={() => toggleEvent(event)}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-mono hover:bg-gray-50",
                      selectedEvents.includes(event) && "bg-gray-50",
                    )}
                  >
                    <MessageSquare className="h-4 w-4 shrink-0 text-gray-400" />
                    {event}
                    {selectedEvents.includes(event) ? (
                      <span className="ml-auto text-xs text-violet-600">
                        Selected
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
              {selectedEvents.length ? (
                <div className="mt-3 space-y-2">
                  {selectedEvents.map((event) => (
                    <div
                      key={event}
                      className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2"
                    >
                      <span className="font-mono text-sm text-gray-700">
                        {event}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleEvent(event)}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between">
            {error ? (
              <p className="text-sm text-red-600">{error}</p>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCreating(false);
                  setUrl("");
                  setSelectedEvents([]);
                  setError("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="space-y-3">
        {list.map((hook) => (
          <div
            key={hook.id}
            className="rounded-xl border border-gray-200 bg-white p-5"
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-sm text-gray-900">
                  {hook.target_url}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  {hook.events?.length || 0} event
                  {(hook.events?.length || 0) === 1 ? "" : "s"}
                </p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
                    aria-label="Actions"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="text-red-600 focus:text-red-600"
                    onClick={() => handleDelete(hook.id)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Remove webhook
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="flex flex-wrap gap-2">
              {(hook.events || []).map((event) => (
                <span
                  key={event}
                  className="rounded-md bg-gray-100 px-2 py-1 font-mono text-xs text-gray-700"
                >
                  {event}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DevelopersPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const [activeTab, setActiveTab] = useState("tokens");

  return (
    <SettingsLayout activeSection="/settings/developers">
      <div className="flex h-full flex-col overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Developers"
            subtitle="Manage API access tokens and webhooks."
          />

          <SettingsPillTabs
            tabs={DEV_TABS}
            activeId={activeTab}
            onChange={setActiveTab}
            ariaLabel="Developer sections"
            showDividerAfterFirst={false}
          />

          {!workspaceId ? (
            <SectionLoader className="py-12" />
          ) : activeTab === "tokens" ? (
            <AccessTokensPanel workspaceId={workspaceId} />
          ) : (
            <WebhooksPanel workspaceId={workspaceId} />
          )}
        </div>
      </div>
    </SettingsLayout>
  );
}

DevelopersPage.getLayout = function getLayout(page) {
  return page;
};
