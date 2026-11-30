//event-management/frontend/components/onboarding/OnboardingEventRecommendations.tsx
import { useEffect, useState } from "react";

import {
  CalendarDays,
  Loader2,
  MapPin,
  Sparkles,
  Star,
} from "lucide-react";

import {
  createEventFromDiscovered,
  listAiSuggestedEvents,
} from "@/lib/eventsService";

interface Props {
  workspaceId: string;
  onComplete: () => void;
}

export default function OnboardingEventRecommendations({
  workspaceId,
  onComplete,
}: Props) {
  const [events, setEvents] = useState<any[]>([]);
  const [selectedEvents, setSelectedEvents] = useState<string[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [creating, setCreating] =
    useState(false);

  useEffect(() => {
    let interval: NodeJS.Timeout;

    const loadEvents = async () => {
      try {
        const response =
          await listAiSuggestedEvents(
            workspaceId,
            {
              sort: "icp",
            }
          );

        const results =
          response?.results ||
          response ||
          [];

        if (results.length > 0) {
          setEvents(results.slice(0, 3));

          setLoading(false);

          if (interval) {
            clearInterval(interval);
          }
        }
      } catch (error) {
        console.error(
          "Failed loading recommendations",
          error
        );
      }
    };

    loadEvents();

    interval = setInterval(
      loadEvents,
      5000
    );

    return () => {
      if (interval) {
        clearInterval(interval);
      }
    };
  }, [workspaceId]);

  const toggleSelection = (
    id: string
  ) => {
    setSelectedEvents((prev) =>
      prev.includes(id)
        ? prev.filter((e) => e !== id)
        : [...prev, id]
    );
  };

  const handleCreateEvents =
    async () => {
      try {
        setCreating(true);

        await Promise.all(
          selectedEvents.map((id) =>
            createEventFromDiscovered(
              workspaceId,
              id
            )
          )
        );

        onComplete();
      } catch (error) {
        console.error(
          "Failed creating events",
          error
        );
      } finally {
        setCreating(false);
      }
    };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-6 bg-white">
        <Loader2 className="w-10 h-10 animate-spin text-[#E56339]" />

        <div className="flex flex-col items-center gap-2">
          <h2 className="text-2xl font-semibold text-[#1a1a1a]">
            Finding Best Events For You
          </h2>

          <p className="text-sm text-[#6f6f6f] text-center max-w-md">
            AI is generating personalized event
            recommendations based on your ICP
            and goals.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#fafafa] min-h-screen px-8 py-10">
      <div className="max-w-7xl mx-auto flex flex-col gap-10">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex flex-col gap-3">

            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#E56339]" />

              <span className="text-sm font-medium text-[#E56339]">
                AI Event Recommendations
              </span>
            </div>

            <div className="flex flex-col gap-2">
              <h1 className="text-4xl font-semibold text-[#1a1a1a]">
                Recommended Events
              </h1>

              <p className="text-[#6f6f6f] text-sm max-w-2xl">
                Based on your ICP, target
                audience, and business goals,
                here are the best-fit events for
                your team.
              </p>
            </div>
          </div>

          <button
            onClick={handleCreateEvents}
            disabled={
              selectedEvents.length === 0 ||
              creating
            }
            className="bg-[#E56339] hover:bg-[#ff6f40] transition-all text-white px-6 py-3 rounded-xl font-medium disabled:opacity-50"
          >
            {creating
              ? "Creating..."
              : `Create ${
                  selectedEvents.length || ""
                } Event${
                  selectedEvents.length > 1
                    ? "s"
                    : ""
                }`}
          </button>
        </div>

        {/* Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">

          {events.map((event) => {
            const selected =
              selectedEvents.includes(
                event.id
              );

            const payload =
              event.payload || {};

            const image =
              payload.image_url ||
              "/images/event-card-bg.jpg";

            const location = [
              event.city,
              event.country,
            ]
              .filter(Boolean)
              .join(", ");

            const startDate = new Date(
              event.start_date
            );

            const endDate = new Date(
              event.end_date
            );

            const formattedDate = `${startDate.toLocaleDateString(
              "en-US",
              {
                month: "short",
                day: "numeric",
              }
            )} - ${endDate.toLocaleDateString(
              "en-US",
              {
                month: "short",
                day: "numeric",
                year: "numeric",
              }
            )}`;

            const icpScore =
              event.icp_fit_score || 0;

            const expectedLeads =
              event.estimated_icp_leads ||
              0;

            const estimatedBudget =
              event.estimated_budget_total ||
              0;

            const bestFor =
              event.icp_fit_reason ||
              "Pipeline generation";

            const roiScore =
              estimatedBudget > 0
                ? Math.min(
                    5,
                    Math.max(
                      1,
                      Math.round(
                        expectedLeads / 10
                      )
                    )
                  )
                : 3;

            return (
              <button
                key={event.id}
                onClick={() =>
                  toggleSelection(event.id)
                }
                className={`bg-white rounded-2xl overflow-hidden border transition-all text-left hover:shadow-lg ${
                  selected
                    ? "border-[#E56339] ring-2 ring-[#E56339]"
                    : "border-[#e5e7eb]"
                }`}
              >

                {/* Image */}
                {/* <div className="h-48 overflow-hidden bg-[#f3f4f6]">
                  <img
                    src={image}
                    alt={event.event_name}
                    className="w-full h-full object-cover"
                  />
                </div> */}

                {/* Content */}
                <div className="p-6 flex flex-col gap-5">

                  {/* Event Name */}
                  <div className="flex flex-col gap-3">
                    <h2 className="text-2xl font-semibold text-[#1a1a1a] leading-tight">
                      {event.event_name}
                    </h2>

                    <div className="flex flex-col gap-2 text-sm text-[#6f6f6f]">

                      <div className="flex items-center gap-2">
                        <CalendarDays className="w-4 h-4 text-primary" />

                        <span>
                          {formattedDate}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-primary" />

                        <span>
                          {location}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* ICP Match */}
                  <div className="flex flex-col gap-3">

                    <div className="flex items-center justify-between">
                      <span className="text-sm text-[#6f6f6f]">
                        ICP Match
                      </span>

                      <span className="font-semibold text-[#1a1a1a]">
                        {icpScore}%
                      </span>
                    </div>

                    <div className="w-full h-2 rounded-full bg-[#e5e7eb] overflow-hidden">
                      <div
                        className="h-full bg-primary"
                        style={{
                          width: `${icpScore}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Metrics */}
                  <div className="flex flex-col gap-4">

                    <div className="flex items-center justify-between">
                      <span className="text-sm text-[#6f6f6f]">
                        ROI Score
                      </span>

                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map(
                          (x) => (
                            <Star
                              key={x}
                              className={`w-4 h-4 ${
                                x <= roiScore
                                  ? "fill-[#facc15] text-[#facc15]"
                                  : "text-[#d1d5db]"
                              }`}
                            />
                          )
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-sm text-[#6f6f6f]">
                        Expected Leads
                      </span>

                      <span className="font-semibold text-[#1a1a1a]">
                        {expectedLeads}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-sm text-[#6f6f6f]">
                        Estimated Budget
                      </span>

                      <span className="font-semibold text-[#1a1a1a]">
                        $
                        {estimatedBudget.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Best For */}
                  <div className="bg-[#f9fafb] rounded-xl p-4 text-sm text-[#4b5563]">
                    {bestFor}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}