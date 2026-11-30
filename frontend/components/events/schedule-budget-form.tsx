import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";

interface ScheduleBudgetFormProps {
  formData: any;
  updateFormData: (updates: any) => void;
  errors?: Record<string, string>;
}

export function ScheduleBudgetForm({
  formData,
  updateFormData,
  errors = {},
}: ScheduleBudgetFormProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value =
      e.target.type === "number"
        ? e.target.value === ""
          ? null
          : parseFloat(e.target.value)
        : e.target.value;
    updateFormData({ [e.target.name]: value });
  };

  return (
    <div className="space-y-4 animate-in border p-4 rounded-md fade-in duration-500">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="allocated_budget">
            Allocated Budget ({workspaceCurrency})
          </Label>
          <Input
            id="allocated_budget"
            name="allocated_budget"
            type="number"
            value={formData.allocated_budget ?? ""}
            onChange={handleChange}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="expected_revenue">Expected Revenue ($)</Label>
          <Input
            id="expected_revenue"
            name="expected_revenue"
            type="number"
            value={formData.expected_revenue ?? ""}
            onChange={handleChange}
          />
        </div>
      </div>
    </div>
  );
}
