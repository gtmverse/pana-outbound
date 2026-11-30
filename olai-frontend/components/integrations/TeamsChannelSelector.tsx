import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { integrationsClient } from "@/lib/integrations/client";
import { Loader2 } from "lucide-react";
import toast from "react-hot-toast";

interface TeamsChannelSelectorProps {
  workspaceId: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}

export function TeamsChannelSelector({
  workspaceId,
  isOpen,
  onOpenChange,
  onSaved,
}: TeamsChannelSelectorProps) {
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [channels, setChannels] = useState<{ id: string; name: string }[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>("");
  const [selectedChannelId, setSelectedChannelId] = useState<string>("");
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen && workspaceId) {
      loadTeams();
    }
  }, [isOpen, workspaceId]);

  useEffect(() => {
    if (selectedTeamId) {
      loadChannels(selectedTeamId);
    } else {
      setChannels([]);
      setSelectedChannelId("");
    }
  }, [selectedTeamId]);

  async function loadTeams() {
    try {
      setLoadingTeams(true);
      const res = await integrationsClient.getTeams(workspaceId);
      setTeams(res.teams || []);
      if (!res.teams?.length) {
        toast.error("No teams found. Please join a team in Microsoft Teams first.");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load teams");
    } finally {
      setLoadingTeams(false);
    }
  }

  async function loadChannels(teamId: string) {
    try {
      setLoadingChannels(true);
      const res = await integrationsClient.getTeamsChannels(workspaceId, teamId);
      setChannels(res.channels || []);
      if (!res.channels?.length) {
        toast.error("No channels found for this team.");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load channels");
    } finally {
      setLoadingChannels(false);
    }
  }

  async function handleSave() {
    if (!selectedTeamId || !selectedChannelId) return;
    try {
      setSaving(true);
      const teamName = teams.find(t => t.id === selectedTeamId)?.name;
      const channelName = channels.find(c => c.id === selectedChannelId)?.name;
      
      await integrationsClient.setTeamsDefaultChannel(
        workspaceId,
        selectedTeamId,
        selectedChannelId,
        teamName,
        channelName
      );
      toast.success("Teams channel saved successfully.");
      onSaved?.();
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to save channel");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Select Teams Channel</DialogTitle>
          <DialogDescription>
            Choose the team and channel where notifications should be sent.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Team</label>
            {loadingTeams ? (
              <div className="flex items-center space-x-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading teams...</span>
              </div>
            ) : teams.length === 0 ? (
              <div className="text-sm text-destructive">No teams found.</div>
            ) : (
              <Select value={selectedTeamId} onValueChange={setSelectedTeamId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a team" />
                </SelectTrigger>
                <SelectContent>
                  {teams.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Channel</label>
            {loadingChannels ? (
              <div className="flex items-center space-x-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading channels...</span>
              </div>
            ) : channels.length === 0 && selectedTeamId ? (
              <div className="text-sm text-destructive">No channels found.</div>
            ) : (
              <Select
                value={selectedChannelId}
                onValueChange={setSelectedChannelId}
                disabled={!selectedTeamId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a channel" />
                </SelectTrigger>
                <SelectContent>
                  {channels.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={!selectedTeamId || !selectedChannelId || saving}
          >
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              "Save"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
