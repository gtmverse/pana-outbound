/** Option lists + fixed card copy for platform event-directory create form. */

export const EVENT_FORMAT_OPTIONS = [
  "Hybrid",
  "In-person",
  "Virtual",
] as const;

export const AUDIENCE_SEGMENT_OPTIONS = [
  "Enterprise (500+)",
  "Mid-market (51–500)",
  "Mixed / Varies",
  "SMB (1–50)",
] as const;

export const EVENT_PRICE_BRACKET_OPTIONS = [
  "$1500–$3000",
  "$3000+",
  "$500–$1500",
  "Free",
  "NPD",
  "Under $500",
] as const;

export const EVENT_INDUSTRY_OPTIONS = [
  "Agriculture, Horticulture & Pet Industry",
  "AI & Machine Learning",
  "APIs",
  "Asset Management",
  "Automotive & Mobility",
  "BFSI",
  "Blockchain",
  "Climate & Energy Tech",
  "Cybersecurity",
  "DevOps & Engineering",
  "E-commerce & DTC Consumers",
  "EdTech",
  "Engineering",
  "Fashion Technology, Apparel, Retail",
  "Fintech",
  "Food, Beverage & Hospitality",
  "Frontend Development",
  "HealthTech",
  "HR Tech & Future of Work",
  "Insurance & InsurTech",
  "Investment Banking & Financial Services",
  "Jewelry, Watches & Luxury Accessories",
  "Manufacturing",
  "Marketing and Growth",
  "MarTech",
  "Media and Advertising",
  "Media, Sports, & Entertainment",
  "MSP & IT Services",
  "Pharmaceuticals",
  "Real Estate & Property Management",
  "SaaS",
  "Sales & RevOps",
  "Software Architecture",
  "Software Development",
  "Software Testing",
  "Technology",
  "Telecommunication",
  "Travel & Tourism",
  "Web Technologies",
] as const;

/** Fixed Webflow card copy — not editable in the create form. */
export const FIXED_CARD_FIELDS = {
  card_1_heading: "Attendee Industry",
  card_1_footer:
    "Some other attendee categories include Retail, Healthcare, Finance and more",
  card_2_heading: "Attendee Job Function",
  card_2_footer:
    "Some other attendee profiles include Engineering, Product, Design and more",
  card_3_heading: "Attendee Seniority",
  card_3_footer:
    "Some other executives from Fortune 500 companies and innovative startups",
} as const;

export const STATUS_OPTIONS = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "archived", label: "Archived" },
] as const;
