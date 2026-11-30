export type FieldType =
  | "text"
  | "email"
  | "phone"
  | "whatsapp"
  | "number"
  | "dropdown"
  | "multiselect"
  | "checkbox"
  | "radio"
  | "textarea"
  | "date"
  | "rating"
  | "divider"
  | "heading"
  | "embed";

export type FieldWidth = "full" | "half";

export interface FormField {
  id: string;
  type: FieldType;
  label: string;
  placeholder?: string;
  help_text?: string;
  required?: boolean;
  /** When true, only business (non-consumer) emails are accepted. */
  business_email_only?: boolean;
  options?: string[]; // for dropdown / multiselect / radio
  min?: number;       // for rating
  max?: number;
  width?: FieldWidth; // "full" (default) | "half"
  /** Embed / iframe URL (https), or extracted from pasted HTML */
  embed_url?: string;
  /** Raw pasted snippet (optional); iframe src may be extracted */
  embed_html?: string;
  /** iframe height in px */
  embed_height?: number;
}

/** Fields that don't collect submission values */
export const NON_INPUT_FIELD_TYPES = ["heading", "divider", "embed"] as const;

/** Preset max-width for the form card (large screens); with `w-full` it spans the viewport on small screens (minus page padding). */
export type FormBoxWidthPreset =
  | "default"
  | "medium"
  | "large"
  | "xl"
  | "full";

export const FORM_BOX_WIDTH_CLASSES: Record<FormBoxWidthPreset, string> = {
  default: "w-full max-w-lg",
  medium: "w-full max-w-xl",
  large: "w-full max-w-3xl",
  xl: "w-full max-w-5xl",
  full: "w-full max-w-7xl",
};

export const FORM_BOX_WIDTH_OPTIONS: {
  value: FormBoxWidthPreset;
  label: string;
}[] = [
  { value: "default", label: "Compact" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
  { value: "xl", label: "Extra large" },
  { value: "full", label: "Maximum" },
];

export function formBoxWidthClass(preset?: FormBoxWidthPreset | string): string {
  const k = preset as FormBoxWidthPreset;
  if (k && FORM_BOX_WIDTH_CLASSES[k]) return FORM_BOX_WIDTH_CLASSES[k];
  return FORM_BOX_WIDTH_CLASSES.default;
}

/** Preset px for question / field labels (and scaled for section headings). */
export type LabelFontSizePreset = "sm" | "md" | "lg";

export const LABEL_FONT_PX: Record<LabelFontSizePreset, number> = {
  sm: 12,
  md: 14,
  lg: 16,
};

/** Default label size when unset (matches previous UI). */
export function labelFontSizePx(
  preset?: LabelFontSizePreset | string | null | undefined
): number {
  const k = preset as LabelFontSizePreset;
  if (k && LABEL_FONT_PX[k] != null) return LABEL_FONT_PX[k];
  return LABEL_FONT_PX.md;
}

export const LABEL_FONT_SIZE_OPTIONS: {
  value: LabelFontSizePreset;
  label: string;
}[] = [
  { value: "sm", label: "Small (12px)" },
  { value: "md", label: "Medium (14px)" },
  { value: "lg", label: "Large (16px)" },
];

export interface FormSettings {
  // Content
  form_title?: string;
  form_description?: string;
  submit_text?: string;
  /** Main headline on the thank-you screen (after 🎉). */
  success_message?: string;
  /** Paragraph under the headline. Empty uses built-in English default. */
  success_followup_text?: string;
  /** After submit: show thank-you screen or redirect (not both). */
  post_submit_action?: "thank_you" | "redirect";
  redirect_url?: string;
  /** When post_submit_action is redirect: same tab or new tab. */
  redirect_target?: "same_tab" | "new_tab";
  // Page + card
  background_color?: string;   // page/canvas background
  form_bg_color?: string;      // white card background
  // Typography
  label_color?: string;
  /** Question / field label font size on the public form and canvas preview. */
  label_font_size?: LabelFontSizePreset;
  alignment?: "left" | "center";
  // Inputs
  input_height?: "sm" | "md" | "lg";
  input_border_radius?: "none" | "sm" | "md" | "lg" | "full";
  input_border_color?: string;
  // Button
  button_color?: string;
  button_width?: "full" | "half";
  button_align?: "left" | "center" | "right";
  // Page layout
  vertical_position?: "top" | "center";
  /** Public form card max width; always full width on narrow viewports (w-full). */
  form_box_width?: FormBoxWidthPreset;
  // Lead behavior (leads module)
  /** Workspace event UUID, or null for no default. */
  default_event_id?: string | null;
  /** Lead status slug applied on convert / auto-convert. */
  default_lead_status?: string | null;
  auto_convert_to_lead?: boolean;
  /** When true, submission stays awaiting_payment until payment confirms registration. */
  paid_registration?: boolean;
  /** open | approval_required | paid (paid uses paid_registration flag). */
  registration_mode?: "open" | "approval_required" | "paid";
  form_template_key?: string;
  /** Thank-you confetti on public form (default true). */
  confetti_enabled?: boolean;
}

/** Default submit button fill on public forms and editor preview. */
export const DEFAULT_FORM_BUTTON_COLOR = "#f97316";

export function formButtonColor(settings?: FormSettings | null): string {
  const raw = (settings?.button_color ?? "").trim();
  return raw || DEFAULT_FORM_BUTTON_COLOR;
}

/** Shown below `success_message` when `success_followup_text` is empty. */
export const DEFAULT_SUCCESS_FOLLOWUP_TEXT =
  "Your response has been submitted. Thanks for taking the time to complete this form.";

export interface FormEmailSettings {
  notify_organizer?: boolean;
  organizer_email?: string;
  send_auto_reply?: boolean;
  auto_reply_subject?: string;
  auto_reply_body?: string;
  reply_to_field_id?: string;
}

export interface FormData {
  id: string;
  name: string;
  description: string;
  status: "draft" | "published";
  module: string;
  fields: FormField[];
  settings: FormSettings;
  lead_mapping: Record<string, string>;
  email_settings: FormEmailSettings;
  view_count: number;
  submission_count?: number;
  updated_at?: string;
}

export const FIELD_TYPE_META: Record<
  FieldType,
  { label: string; icon: string; description: string }
> = {
  text:        { label: "Text",        icon: "Type",        description: "Single-line text input" },
  email:       { label: "Email",       icon: "Mail",        description: "Email address input" },
  phone:       { label: "Phone",       icon: "Phone",       description: "Phone number input" },
  whatsapp:    { label: "WhatsApp Number", icon: "MessageCircle", description: "WhatsApp number - used for campaigns" },
  number:      { label: "Number",      icon: "Hash",        description: "Numeric input" },
  dropdown:    { label: "Dropdown",    icon: "ChevronDown", description: "Single option select" },
  multiselect: { label: "Multi-select","icon": "CheckSquare","description": "Multiple options" },
  checkbox:    { label: "Checkbox",    icon: "Square",      description: "Single yes / no checkbox" },
  radio:       { label: "Radio",       icon: "Circle",      description: "Single choice" },
  textarea:    { label: "Textarea",    icon: "AlignLeft",   description: "Multi-line text" },
  date:        { label: "Date",        icon: "Calendar",    description: "Date picker" },
  rating:      { label: "Rating",      icon: "Star",        description: "Star rating" },
  divider:     { label: "Divider",     icon: "Minus",       description: "Visual separator" },
  heading:     { label: "Heading",     icon: "Heading",     description: "Section heading" },
  embed:       { label: "Embed",       icon: "Code",        description: "Calendly, video, or iframe embed" },
};

export const LEAD_FIELD_OPTIONS = [
  { value: "first_name",   label: "First Name" },
  { value: "last_name",    label: "Last Name" },
  { value: "email",        label: "Email" },
  { value: "phone",        label: "Phone" },
  { value: "company",      label: "Company" },
  { value: "job_title",    label: "Job Title" },
  { value: "city",         label: "City" },
  { value: "country",      label: "Country" },
  { value: "linkedin_url", label: "LinkedIn URL" },
  { value: "notes",        label: "Notes" },
];
