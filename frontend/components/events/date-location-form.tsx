import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker, parsePickerDate } from "@/components/ui/date-picker";
import { TimePicker } from "@/components/ui/time-picker";
import { PlacesAutocompleteInput } from "@/components/ui/places-autocomplete-input";
import { DEFAULT_TIME_SUGGESTION_INTERVAL } from "@/lib/timePickerUtils";
import {
  eventDateTimeChangeToastMessage,
  normalizeEventDateTimes,
} from "@/lib/eventDateValidation";
import {
  EventFormSection,
  EVENT_FORM_LABEL_CLASS,
  eventFormInputClass,
} from "@/components/events/event-form-ui";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";

interface DateLocationFormProps {
  formData: any;
  updateFormData: (updates: any) => void;
  errors?: Record<string, string>;
}

export function DateLocationForm({
  formData,
  updateFormData,
  errors = {},
}: DateLocationFormProps) {
  const handleDateChange = (name: "start_date" | "end_date", value: string) => {
    const normalized = normalizeEventDateTimes({
      ...formData,
      [name]: value,
    });
    updateFormData(normalized);

    const message = eventDateTimeChangeToastMessage(name, normalized);
    if (message) {
      toast.error(message);
    }
  };

  const handleTimeChange = (name: "start_time" | "end_time", value: string) => {
    const normalized = normalizeEventDateTimes({
      ...formData,
      [name]: value,
    });
    updateFormData(normalized);

    const message = eventDateTimeChangeToastMessage(name, normalized);
    if (message) {
      toast.error(message);
    }
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    updateFormData({ [name]: value });
  };

  const handlePlaceSelect = (place: any) => {
    const addressComponents = place.address_components || [];

    const getComponent = (type: string) => {
      const comp = addressComponents.find((c: any) => c.types.includes(type));
      return comp ? comp.long_name : "";
    };

    const streetNumber = getComponent("street_number");
    const route = getComponent("route");
    const city =
      getComponent("locality") || getComponent("sublocality_level_1");
    const state = getComponent("administrative_area_level_1");
    const country = getComponent("country");

    updateFormData({
      venue_name: place.name || "",
      address: streetNumber ? `${streetNumber} ${route}`.trim() : route,
      city: city || "",
      state: state || "",
      country: country || "",
      map_link:
        place.url ||
        `https://www.google.com/maps/search/?api=1&query=${place.geometry.location.lat},${place.geometry.location.lng}&query_place_id=${place.place_id}`,
    });
  };

  const startDate = parsePickerDate(formData.start_date);

  return (
    <EventFormSection title="Date & location">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="start_date" className={EVENT_FORM_LABEL_CLASS}>
            Start date
          </Label>
          <DatePicker
            id="start_date"
            value={formData.start_date || ""}
            onChange={(value) => handleDateChange("start_date", value)}
            placeholder="Select start date"
            variant="form"
            hasError={!!errors.start_date}
          />
          {errors.start_date && (
            <p className="text-xs text-red-500">{errors.start_date}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="start_time" className={EVENT_FORM_LABEL_CLASS}>
            Start time
          </Label>
          <TimePicker
            id="start_time"
            name="start_time"
            value={formData.start_time || ""}
            onChange={(value) => handleTimeChange("start_time", value)}
            variant="form"
            hasError={!!errors.start_time}
            suggestionInterval={DEFAULT_TIME_SUGGESTION_INTERVAL}
          />
          {errors.start_time && (
            <p className="text-xs text-red-500">{errors.start_time}</p>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="end_date" className={EVENT_FORM_LABEL_CLASS}>
            End date
          </Label>
          <DatePicker
            id="end_date"
            value={formData.end_date || ""}
            onChange={(value) => handleDateChange("end_date", value)}
            placeholder="Select end date"
            variant="form"
            hasError={!!errors.end_date}
            fromDate={startDate}
            defaultMonth={parsePickerDate(formData.end_date) ?? startDate}
          />
          {errors.end_date && (
            <p className="text-xs text-red-500">{errors.end_date}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="end_time" className={EVENT_FORM_LABEL_CLASS}>
            End time
          </Label>
          <TimePicker
            id="end_time"
            name="end_time"
            value={formData.end_time || ""}
            onChange={(value) => handleTimeChange("end_time", value)}
            variant="form"
            hasError={!!errors.end_time}
            suggestionInterval={DEFAULT_TIME_SUGGESTION_INTERVAL}
          />
          {errors.end_time && (
            <p className="text-xs text-red-500">{errors.end_time}</p>
          )}
        </div>
      </div>

      <div className="space-y-2 border-t border-gray-100 pt-4">
        <Label htmlFor="venue_name" className={EVENT_FORM_LABEL_CLASS}>
          Venue name
        </Label>
        <PlacesAutocompleteInput
          id="venue_name"
          name="venue_name"
          value={formData.venue_name || ""}
          onChange={(val) => updateFormData({ venue_name: val })}
          onPlaceSelect={handlePlaceSelect}
          placeholder="e.g. Grand Ballroom, Hilton"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="address" className={EVENT_FORM_LABEL_CLASS}>
          Event address
        </Label>
        <Input
          id="address"
          name="address"
          value={formData.address || ""}
          onChange={handleTextChange}
          placeholder="Street address"
          className={cn(eventFormInputClass(), "h-9")}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="city" className={EVENT_FORM_LABEL_CLASS}>
            City
          </Label>
          <Input
            id="city"
            name="city"
            value={formData.city || ""}
            onChange={handleTextChange}
            placeholder="City"
            className={cn(eventFormInputClass(), "h-9")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="state" className={EVENT_FORM_LABEL_CLASS}>
            State
          </Label>
          <Input
            id="state"
            name="state"
            value={formData.state || ""}
            onChange={handleTextChange}
            placeholder="State/Province"
            className={cn(eventFormInputClass(), "h-9")}
          />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="country" className={EVENT_FORM_LABEL_CLASS}>
            Country
          </Label>
          <Input
            id="country"
            name="country"
            value={formData.country || ""}
            onChange={handleTextChange}
            placeholder="Country"
            className={cn(eventFormInputClass(), "h-9")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="map_link" className={EVENT_FORM_LABEL_CLASS}>
            Map link (URL)
          </Label>
          <Input
            id="map_link"
            name="map_link"
            value={formData.map_link || ""}
            onChange={handleTextChange}
            placeholder="https://maps.google.com/..."
            className={cn(eventFormInputClass(), "h-9")}
          />
        </div>
      </div>
    </EventFormSection>
  );
}
