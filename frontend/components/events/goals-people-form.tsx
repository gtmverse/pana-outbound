import { NumberInput } from "@/components/ui/number-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import useSWR, { mutate } from "swr";
import apiClient from "@/lib/apiClient";
import CurrencySelect from "@/components/expenses/CurrencySelect";
import {
  EventFormSection,
  EventFormLabel,
  EVENT_FORM_LABEL_CLASS,
  eventFormInputClass,
} from "@/components/events/event-form-ui";
import { cn } from "@/lib/utils";
import {
  TARGET_ICP_FIELD_HINT,
  TARGET_ICP_PLACEHOLDER,
} from "@/lib/eventIcp";
import { workspacePath } from "@/lib/workspacePath";
import { EventGoalsForm } from "@/components/events/event-goals-form";
import { EventIcpPicker } from "@/components/events/event-icp-picker";
import { isIcpProfilesUiEnabled } from "@/lib/icpProfilesFeature";
import type { EventGoals } from "@/lib/eventGoals";

interface EventFormSectionProps {
  formData: any;
  updateFormData: (updates: any) => void;
  errors?: Record<string, string>;
  workspaceId?: string;
}

export function TargetIcpForm({
  formData,
  updateFormData,
  workspaceId,
}: Pick<EventFormSectionProps, "formData" | "updateFormData" | "workspaceId">) {
  const notesField = (
    <Textarea
      id="target_icp"
      name="target_icp"
      value={formData.target_icp || ""}
      onChange={(e) => updateFormData({ target_icp: e.target.value })}
      placeholder={TARGET_ICP_PLACEHOLDER}
      rows={3}
      className={cn(
        eventFormInputClass(),
        "min-h-[84px] resize-y text-sm leading-relaxed",
      )}
    />
  );

  if (workspaceId && isIcpProfilesUiEnabled()) {
    return (
      <EventFormSection
        title="Target ICP for this event"
        hint="Pick the saved ICP this event is for. It drives pre-event signals, prospect suggestions and lead scoring. Add notes for anything specific to this event."
      >
        <EventIcpPicker
          workspaceId={workspaceId}
          value={formData.icp_profile || null}
          onChange={(icp_profile) => updateFormData({ icp_profile })}
          eventText={[formData.name, formData.description].filter(Boolean).join(" ")}
          notes={formData.target_icp || ""}
        />
        <div className="mt-5">
          <Label htmlFor="target_icp" className={EVENT_FORM_LABEL_CLASS}>
            Notes for this event (optional)
          </Label>
          <p className="mb-2 mt-0.5 text-xs text-gray-500">
            Extra roles or details for this event only. They add to the ICP above without changing it.
          </p>
          {notesField}
        </div>
      </EventFormSection>
    );
  }

  return (
    <EventFormSection
      title="Target ICP for this event"
      hint={TARGET_ICP_FIELD_HINT}
    >
      {notesField}
      {workspaceId ? (
        <p className="mt-2 text-xs text-gray-500">
          Workspace default ICP is used when this field is empty. Update it in{" "}
          <a
            href={workspacePath(workspaceId, "/settings/icp")}
            className="font-medium text-[#8061FF] hover:underline"
          >
            Event discovery (ICP) settings
          </a>
          .
        </p>
      ) : null}
    </EventFormSection>
  );
}

export function GoalsPeopleForm({
  formData,
  updateFormData,
  errors = {},
  workspaceId,
}: EventFormSectionProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const inferredWorkspaceId = userData?.active_workspace?.id;
  const activeWorkspaceId = workspaceId || inferredWorkspaceId;
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const value =
      e.target.type === "number"
        ? e.target.value === ""
          ? null
          : Math.max(0, parseFloat(e.target.value))
        : e.target.value;
    updateFormData({ [e.target.name]: value });
  };

  return (
    <EventFormSection title="Goals" hint="Objectives, budget, and targets.">
        <EventGoalsForm
          value={formData.event_goals as EventGoals | undefined}
          onChange={(event_goals) => updateFormData({ event_goals })}
          workspaceId={activeWorkspaceId}
          errors={errors}
        />

        <div className="grid grid-cols-1 gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="allocated_budget" className={EVENT_FORM_LABEL_CLASS}>
            Allocated budget ({workspaceCurrency})
          </Label>
          <NumberInput
            id="allocated_budget"
            name="allocated_budget"
            min={0}
            step="0.01"
            value={formData.allocated_budget ?? ""}
            onChange={handleChange}
            placeholder="0.00"
            className={cn(eventFormInputClass(), "h-9")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="expected_revenue" className={EVENT_FORM_LABEL_CLASS}>
            Expected revenue influence ({workspaceCurrency})
          </Label>
          <NumberInput
            id="expected_revenue"
            name="expected_revenue"
            min={0}
            step="0.01"
            value={formData.expected_revenue ?? ""}
            onChange={handleChange}
            placeholder="0.00"
            className={cn(eventFormInputClass(), "h-9")}
          />
        </div>
      </div>

      {workspaceId && (
        <div className="space-y-2 border-t border-gray-100 pt-4">
          <EventFormLabel
            htmlFor="default_expense_currency"
            hint="Pre-fills the currency when logging expenses for this event."
          >
            Default expense currency
          </EventFormLabel>
          <CurrencySelect
            workspaceId={workspaceId}
            value={formData.default_expense_currency || workspaceCurrency}
            onChange={(code) =>
              updateFormData({ default_expense_currency: code })
            }
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="expected_leads" className={EVENT_FORM_LABEL_CLASS}>
            Expected leads
          </Label>
          <NumberInput
            id="expected_leads"
            name="expected_leads"
            min={0}
            step="1"
            value={formData.expected_leads ?? ""}
            onChange={handleChange}
            className={cn(eventFormInputClass(), "h-9")}
          />
        </div>
        <div className="space-y-2">
          <Label
            htmlFor="expected_demo_bookings"
            className={EVENT_FORM_LABEL_CLASS}
          >
            Expected demo bookings
          </Label>
          <NumberInput
            id="expected_demo_bookings"
            name="expected_demo_bookings"
            min={0}
            step="1"
            value={formData.expected_demo_bookings ?? ""}
            onChange={handleChange}
            className={cn(eventFormInputClass(), "h-9")}
          />
        </div>
      </div>
    </EventFormSection>
  );
}
