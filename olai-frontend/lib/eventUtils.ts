// Format date and time safely
export const formatDateTime = (dateString: string | null | undefined) => {
  if (!dateString) return { date: "TBA", time: "TBA" };

  try {
    const date = new Date(dateString);

    // Check if date is valid
    if (isNaN(date.getTime())) {
      return { date: "Invalid Date", time: "" };
    }

    const formattedDate = date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

    const formattedTime = date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });

    return { date: formattedDate, time: formattedTime };
  } catch (error) {
    return { date: "Invalid Date", time: "" };
  }
};

// Get status badge styling (events: active | completed)
export const getStatusBadge = (status: string | null | undefined) => {
  const statusLower = status?.toLowerCase();
  if (statusLower === "completed" || statusLower === "closed") {
    return {
      bg: "bg-gray-100 border-gray-200",
      text: "text-gray-600",
      label: "Completed",
    };
  }
  if (
    statusLower === "active" ||
    statusLower === "live" ||
    !statusLower
  ) {
    return {
      bg: "bg-emerald-50 border-emerald-200",
      text: "text-emerald-700",
      label: "Active",
    };
  }
  return {
    bg: "bg-gray-100 border-gray-200",
    text: "text-gray-600",
    label: status?.charAt(0).toUpperCase() + status?.slice(1) || "Active",
  };
};

/** Owned vs sponsored badge (from custom_fields_data.event_participation). */
export const getParticipationBadge = (
  customFields?: Record<string, unknown> | null,
) => {
  if (customFields?.event_participation === "owned") {
    return {
      bg: "bg-violet-50 border-violet-200",
      text: "text-violet-700",
      label: "Owned",
    };
  }
  return {
    bg: "bg-gray-100 border-gray-200",
    text: "text-gray-600",
    label: "Sponsored",
  };
};
