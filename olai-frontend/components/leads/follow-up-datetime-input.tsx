import { Clock, X } from "lucide-react";
import { DatePicker } from "@/components/ui/date-picker";
import { TimePicker } from "@/components/ui/time-picker";
import { DEFAULT_TIME_SUGGESTION_INTERVAL } from "@/lib/timePickerUtils";
import {
  combineFollowUpDateTime,
  followUpValueHasTime,
  parseFollowUpDateTime,
} from "@/lib/leadFieldOptions";

type FollowUpDateTimeInputProps = {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  dateId?: string;
};

/**
 * Next follow-up picker: a date, plus an optional time. The value is
 * "YYYY-MM-DD" without a time and "YYYY-MM-DDTHH:MM" with one (see
 * followUpPayload). A follow-up with a time also gets a reminder an hour before.
 */
export function FollowUpDateTimeInput({
  value,
  onChange,
  disabled = false,
  className,
  dateId = "follow_up_date",
}: FollowUpDateTimeInputProps) {
  const { date, hour, minute } = parseFollowUpDateTime(value);
  const hasTime = followUpValueHasTime(value);

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[10rem] flex-1">
          <DatePicker
            id={dateId}
            value={date}
            onChange={(nextDate) => {
              if (!nextDate) {
                onChange("");
                return;
              }
              onChange(hasTime ? combineFollowUpDateTime(nextDate, hour, minute) : nextDate);
            }}
            placeholder="Select date"
            variant="form"
            disabled={disabled}
          />
        </div>
        {date && hasTime ? (
          <div className="flex items-center gap-1">
            <TimePicker
              id={`${dateId}_time`}
              aria-label="Follow-up time"
              value={`${hour}:${minute}`}
              onChange={(nextTime) => {
                const [h = "09", m = "00"] = String(nextTime || "").split(":");
                onChange(combineFollowUpDateTime(date, h, m));
              }}
              variant="form"
              className="w-28"
              disabled={disabled}
              suggestionInterval={DEFAULT_TIME_SUGGESTION_INTERVAL}
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(date)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
              aria-label="Remove follow-up time"
              title="Remove time"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}
        {date && !hasTime ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(combineFollowUpDateTime(date, "09", "00"))}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-dashed border-gray-300 px-2.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
          >
            <Clock className="h-3.5 w-3.5" />
            Add time
          </button>
        ) : null}
      </div>
    </div>
  );
}
