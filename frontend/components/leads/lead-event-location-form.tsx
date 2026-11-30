import { useEffect, useState } from "react";
import apiClient from "@/lib/apiClient";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";

export function LeadEventLocationForm({
  formData,
  updateFormData,
  workspaceId,
}) {
  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  // Fetch events for the workspace
  useEffect(() => {
    if (workspaceId) {
      fetchEvents();
    }
  }, [workspaceId]);

  async function fetchEvents() {
    try {
      setLoadingEvents(true);
      const response = await apiClient.get(`/v1/${workspaceId}/events/`);
      const data = response.results;

      if (Array.isArray(data)) {
        setEvents(data);
      } else {
        setEvents([]);
      }
    } catch (error) {
      console.error("Failed to fetch events", error);
      setEvents([]);
    } finally {
      setLoadingEvents(false);
    }
  }

  return (
    <div className="space-y-6 animate-in border border-gray-200 p-6 rounded-lg fade-in duration-500 bg-white">
      <div className="flex gap-2">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#000000"
          strokeLinecap="round"
          strokeLinejoin="round"
          height={24}
          width={24}
        >
          <path
            d="M11 21H6a2 2 0 0 1 -2 -2V7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v3.5"
            strokeWidth={2}
          />
          <path d="M16 3v4" strokeWidth={2} />
          <path d="M8 3v4" strokeWidth={2} />
          <path d="M4 11h11" strokeWidth={2} />
          <path
            d="m17.8 20.817 -2.172 1.138a0.392 0.392 0 0 1 -0.568 -0.41l0.415 -2.411 -1.757 -1.707a0.389 0.389 0 0 1 0.217 -0.665l2.428 -0.352 1.086 -2.193a0.392 0.392 0 0 1 0.702 0l1.086 2.193 2.428 0.352a0.39 0.39 0 0 1 0.217 0.665l-1.757 1.707 0.414 2.41a0.39 0.39 0 0 1 -0.567 0.411L17.8 20.817z"
            strokeWidth={2}
          />
        </svg>
        <h2 className="text-lg font-semibold text-gray-900">Event Selection</h2>
      </div>

      {/* Event Selection */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Event <span className="text-red-500">*</span>
        </label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              disabled={loadingEvents}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-ring bg-white text-left flex items-center justify-between hover:border-gray-300 transition-colors disabled:bg-gray-50 disabled:cursor-not-allowed"
            >
              <span className="text-gray-900">
                {loadingEvents
                  ? "Loading events..."
                  : formData.event
                  ? events.find((e) => e.id === formData.event)?.name || "Choose an event"
                  : "Choose an event"}
              </span>
              <ChevronDown className="w-4 h-4 text-gray-500" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-96">
            <DropdownMenuRadioGroup
              value={formData.event || ""}
              onValueChange={(value) => updateFormData({ event: value })}
            >
              {events.map((event) => (
                <DropdownMenuRadioItem key={event.id} value={event.id}>
                  {event.name} ({event.start_date?.split("T")[0]})
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
