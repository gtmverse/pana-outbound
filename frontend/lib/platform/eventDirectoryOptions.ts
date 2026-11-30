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

const INDUSTRY_SLUGS: Record<string, string> = {
  "Agriculture, Horticulture & Pet Industry": "agriculture-horticulture-pet-industry",
  "AI & Machine Learning": "ai-and-machine-learning",
  APIs: "apis",
  "Asset Management": "asset-management",
  "Automotive & Mobility": "automotive-mobility",
  BFSI: "bfsi",
  Blockchain: "blockchain",
  "Climate & Energy Tech": "climate-and-energy-tech",
  Cybersecurity: "cybersecurity",
  "DevOps & Engineering": "devops-and-eng",
  "E-commerce & DTC Consumers": "e-commerce-and-dtc-consumers",
  EdTech: "edtech",
  Engineering: "engineering",
  "Fashion Technology, Apparel, Retail": "fashion-technology-apparel-retail",
  Fintech: "fintech",
  "Food, Beverage & Hospitality": "food-beverage-hospitality",
  "Frontend Development": "frontend-development",
  HealthTech: "healthtech",
  "HR Tech & Future of Work": "hr-tech-and-future-of-work",
  "Insurance & InsurTech": "insurance-insurtech",
  "Investment Banking & Financial Services": "investment-banking-financial-services",
  "Jewelry, Watches & Luxury Accessories": "jewelry-watches-luxury-accessories",
  Manufacturing: "manufacturing",
  "Marketing and Growth": "marketing-and-growth",
  MarTech: "martech",
  "Media and Advertising": "media-and-advertising",
  "Media, Sports, & Entertainment": "media-sports-entertainment",
  "MSP & IT Services": "msp-it-services",
  Pharmaceuticals: "pharmaceuticals",
  "Real Estate & Property Management": "real-estate-property-management",
  SaaS: "saas",
  "Sales & RevOps": "sales-and-revops",
  "Software Architecture": "software-architecture",
  "Software Development": "software-development",
  "Software Testing": "software-testing",
  Technology: "technology",
  Telecommunication: "telecommunication",
  "Travel & Tourism": "travel-tourism",
  "Web Technologies": "web-technologies",
};

const FORMAT_SLUGS: Record<string, string> = {
  Hybrid: "hybrid",
  "In-person": "in-person",
  Virtual: "virtual",
};

const AUDIENCE_SLUGS: Record<string, string> = {
  "Enterprise (500+)": "enterprise-500",
  "Mid-market (51–500)": "mid-market-51-500",
  "Mixed / Varies": "mixed-varies",
  "SMB (1–50)": "smb-1-50",
};

const PRICE_SLUGS: Record<string, string> = {
  "$1500–$3000": "1500--3000",
  "$3000+": "3000",
  "$500–$1500": "500--1500",
  Free: "free",
  NPD: "not-publicly-disclosed",
  "Under $500": "under-500",
};

export function taxonomyChoices(field: string) {
  const lists: Record<string, { labels: readonly string[]; slugs: Record<string, string> }> = {
    industry: { labels: EVENT_INDUSTRY_OPTIONS, slugs: INDUSTRY_SLUGS },
    format: { labels: EVENT_FORMAT_OPTIONS, slugs: FORMAT_SLUGS },
    audience_segment: { labels: AUDIENCE_SEGMENT_OPTIONS, slugs: AUDIENCE_SLUGS },
    price_bracket: { labels: EVENT_PRICE_BRACKET_OPTIONS, slugs: PRICE_SLUGS },
  };
  const list = lists[field];
  if (!list) return [];
  return list.labels.map((label) => ({
    label,
    value: list.slugs[label] || label,
  }));
}

export const STATUS_OPTIONS = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "archived", label: "Archived" },
] as const;
