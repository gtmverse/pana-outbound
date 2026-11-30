import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { TimePicker } from "@/components/ui/time-picker";
import { Label } from "@/components/ui/label";
import {
  EventFormSection,
  EVENT_FORM_LABEL_CLASS,
  eventFormInputClass,
} from "@/components/events/event-form-ui";
import { DEFAULT_TIME_SUGGESTION_INTERVAL } from "@/lib/timePickerUtils";
import { cn } from "@/lib/utils";
import {
  defaultCompanyParticipation,
  mergeCompanyParticipation,
  PARTICIPATION_MODE_OPTIONS,
  type CompanyParticipation,
} from "@/lib/companyParticipation";

interface CompanyParticipationFormProps {
  value: CompanyParticipation | null | undefined;
  onChange: (value: CompanyParticipation) => void;
  errors?: Record<string, string>;
}

export function CompanyParticipationForm({
  value,
  onChange,
  errors = {},
}: CompanyParticipationFormProps) {
  const participation = mergeCompanyParticipation(value);

  const update = (patch: Partial<CompanyParticipation>) => {
    onChange({ ...participation, ...patch });
  };

  const toggleMode = (key: keyof CompanyParticipation, checked: boolean) => {
    update({ [key]: checked });
  };

  return (
    <EventFormSection
      title="Your participation"
      hint="Optional — how your company is involved at this sponsored event. Used in reports and ROI analysis."
    >
      <div className="space-y-3">
        {PARTICIPATION_MODE_OPTIONS.map((option) => {
          const checked = Boolean(participation[option.key]);
          return (
            <label
              key={option.key}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-3 transition-colors",
                checked
                  ? "border-violet-200 bg-violet-50/60"
                  : "border-gray-200 bg-white hover:border-gray-300",
              )}
            >
              <Checkbox
                checked={checked}
                onCheckedChange={(next) =>
                  toggleMode(option.key, next === true)
                }
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-900">
                  {option.label}
                </span>
                <span className="mt-0.5 block text-xs text-gray-500">
                  {option.description}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      {errors.company_participation ? (
        <p className="text-xs text-red-500">{errors.company_participation}</p>
      ) : null}

      {participation.sponsor_exhibit ? (
        <div className="grid grid-cols-1 gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="sponsor_tier" className={EVENT_FORM_LABEL_CLASS}>
              Sponsorship tier
            </Label>
            <Input
              id="sponsor_tier"
              value={participation.sponsor_tier}
              onChange={(e) => update({ sponsor_tier: e.target.value })}
              placeholder="e.g. Gold sponsor"
              className={eventFormInputClass()}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="booth_number" className={EVENT_FORM_LABEL_CLASS}>
              Booth number
            </Label>
            <Input
              id="booth_number"
              value={participation.booth_number}
              onChange={(e) => update({ booth_number: e.target.value })}
              placeholder="e.g. B12"
              className={eventFormInputClass()}
            />
          </div>
        </div>
      ) : null}

      {participation.speak ? (
        <div className="grid grid-cols-1 gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="session_title" className={EVENT_FORM_LABEL_CLASS}>
              Session title
            </Label>
            <Input
              id="session_title"
              value={participation.session_title}
              onChange={(e) => update({ session_title: e.target.value })}
              placeholder="e.g. Scaling event ROI"
              className={eventFormInputClass()}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="speaker_name" className={EVENT_FORM_LABEL_CLASS}>
              Speaker name
            </Label>
            <Input
              id="speaker_name"
              value={participation.speaker_name}
              onChange={(e) => update({ speaker_name: e.target.value })}
              placeholder="Internal presenter"
              className={eventFormInputClass()}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="session_date" className={EVENT_FORM_LABEL_CLASS}>
              Session date
            </Label>
            <DatePicker
              id="session_date"
              value={participation.session_date}
              onChange={(value) => update({ session_date: value })}
              placeholder="Select session date"
              variant="form"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="session_time" className={EVENT_FORM_LABEL_CLASS}>
              Session time
            </Label>
            <TimePicker
              id="session_time"
              value={participation.session_time}
              onChange={(value) => update({ session_time: value })}
              variant="form"
              suggestionInterval={DEFAULT_TIME_SUGGESTION_INTERVAL}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="session_location" className={EVENT_FORM_LABEL_CLASS}>
              Location
            </Label>
            <Input
              id="session_location"
              value={participation.session_location}
              onChange={(e) => update({ session_location: e.target.value })}
              placeholder="e.g. Main Hall, Room B"
              className={eventFormInputClass()}
            />
          </div>
        </div>
      ) : null}
    </EventFormSection>
  );
}

export function emptyCompanyParticipationForOwned() {
  return defaultCompanyParticipation();
}
