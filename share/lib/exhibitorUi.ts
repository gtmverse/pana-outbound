/** Pill colours shared with the organiser app's Exhibitors tab. */

export function tierTone(tier: string): string {
  switch (tier) {
    case "platinum":
      return "bg-slate-900 text-white ring-slate-900";
    case "gold":
      return "bg-amber-50 text-amber-800 ring-amber-200";
    case "silver":
      return "bg-gray-100 text-gray-700 ring-gray-300";
    case "bronze":
      return "bg-orange-50 text-orange-800 ring-orange-200";
    case "partner":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    default:
      return "bg-gray-50 text-gray-600 ring-gray-200";
  }
}

export function ratingTone(rating: string): string {
  switch (rating) {
    case "hot":
      return "bg-red-50 text-red-700 ring-red-200";
    case "warm":
      return "bg-amber-50 text-amber-700 ring-amber-200";
    case "cold":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    default:
      return "bg-gray-50 text-gray-600 ring-gray-200";
  }
}

export function leadStatusTone(status: string): string {
  switch (status) {
    case "qualified":
      return "bg-blue-50 text-blue-700 ring-blue-200";
    case "won":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "lost":
      return "bg-gray-100 text-gray-600 ring-gray-200";
    case "contacted":
      return "bg-violet-50 text-violet-700 ring-violet-200";
    default:
      return "bg-gray-50 text-gray-700 ring-gray-200";
  }
}
