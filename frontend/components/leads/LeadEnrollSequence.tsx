// @ts-nocheck
import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { GitBranch } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiClient } from "@/lib/apiClient";

export function LeadEnrollSequence({ workspaceId, leadId, canManage = false }) {
  const [selectedSequence, setSelectedSequence] = useState("");
  const [loading, setLoading] = useState(false);

  const { data: sequencesData } = useSWR(
    workspaceId ? `email-sequences-${workspaceId}` : null,
    () => apiClient.getEmailSequences(workspaceId),
  );

  const sequences = (sequencesData?.results || sequencesData || []).filter(
    (s) => s.status === "active" || s.trigger_type === "manual_enrollment",
  );

  if (!canManage || !workspaceId || !leadId) return null;

  const handleEnroll = async () => {
    if (!selectedSequence) return;
    setLoading(true);
    try {
      const result = await apiClient.enrollLeadsInSequence(
        workspaceId,
        selectedSequence,
        [leadId],
      );
      if (result.enrolled?.length) {
        toast.success("Lead enrolled in sequence");
      } else {
        toast.error("Could not enroll lead (may already be enrolled or ineligible)");
      }
    } catch (err) {
      toast.error(err?.message || "Enrollment failed");
    } finally {
      setLoading(false);
    }
  };

  if (sequences.length === 0) return null;

  return (
    <div className="rounded-lg border p-4 space-y-3 bg-card">
      <div className="flex items-center gap-2 text-sm font-medium">
        <GitBranch className="h-4 w-4" />
        Email sequence
      </div>
      <div className="flex gap-2">
        <Select value={selectedSequence} onValueChange={setSelectedSequence}>
          <SelectTrigger className="flex-1">
            <SelectValue placeholder="Select sequence" />
          </SelectTrigger>
          <SelectContent>
            {sequences.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          size="sm"
          disabled={!selectedSequence || loading}
          onClick={handleEnroll}
        >
          Enroll
        </Button>
      </div>
    </div>
  );
}
