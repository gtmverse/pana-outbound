import { useState, useEffect } from "react";
import {
  HiOutlineChevronDown,
  HiOutlineEnvelope,
  HiOutlinePhone,
  HiOutlineXMark,
} from "react-icons/hi2";
import { FaLinkedinIn, FaWhatsapp } from "react-icons/fa6";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import {
  DETAILED_NEXT_ACTION_MAX_LENGTH,
  FOLLOW_UP_REMINDER_OPTIONS,
  NEXT_ACTION_OPTIONS,
  PREFERRED_CONTACT_METHOD_OPTIONS,
  labelForOption,
} from "@/lib/leadFieldOptions";
import { FollowUpDateTimeInput } from "@/components/leads/follow-up-datetime-input";
import {
  LeadFormSection,
  LEAD_FORM_LABEL_CLASS,
  leadFormInputClass,
  leadFormSelectButtonClass,
} from "@/components/leads/lead-form-ui";
import { toast } from "react-hot-toast";
import { Plus } from "lucide-react";
import Button from "../ui/button";
import TagForm from "../settings/tag-form";
import { cn } from "@/lib/utils";

const CONTACT_METHOD_ICONS = {
  email: HiOutlineEnvelope,
  phone: HiOutlinePhone,
  whatsapp: FaWhatsapp,
  linkedin: FaLinkedinIn,
} as const;

function LeadFormSelect({
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label className={LEAD_FORM_LABEL_CLASS}>{label}</label>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={leadFormSelectButtonClass()}>
            <span className="truncate text-sm">
              {labelForOption(value, options, placeholder)}
            </span>
            <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-[var(--radix-dropdown-menu-trigger-width)]"
        >
          <DropdownMenuRadioGroup
            value={value || ""}
            onValueChange={onChange}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function PreferredContactTiles({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {PREFERRED_CONTACT_METHOD_OPTIONS.map((option) => {
        const selected = value === option.value;
        const Icon = CONTACT_METHOD_ICONS[option.value as keyof typeof CONTACT_METHOD_ICONS];
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              "flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-medium transition-colors sm:text-sm",
              selected
                ? "border-primary bg-primary/5 text-primary"
                : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
            )}
          >
            {Icon ? <Icon className="h-4 w-4" /> : null}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function LeadAdditionalForm({ formData, updateFormData }) {
  const [workspaceId, setWorkspaceId] = useState(null);
  const [isTagFormOpen, setIsTagFormOpen] = useState(false);

  useEffect(() => {
    const getWorkspaceId = async () => {
      try {
        const userData = await apiClient.getMe();
        setWorkspaceId(userData.active_workspace?.id);
      } catch (error) {
        console.error("Error fetching workspace:", error);
      }
    };
    getWorkspaceId();
  }, []);

  const { data: tagsData, mutate: mutateTags } = useSWR(
    workspaceId ? `/tags/${workspaceId}` : null,
    () => (workspaceId ? apiClient.getTags(workspaceId) : []),
  );

  const availableTags = Array.isArray(tagsData)
    ? tagsData
    : tagsData?.results || [];

  const detailedLength = (formData.detailed_next_action || "").length;

  const handleSelectTag = (tagId) => {
    const selectedTag = availableTags.find((t) => t.tag_id === tagId);
    const currentTags = Array.isArray(formData.tags) ? formData.tags : [];
    if (selectedTag && !currentTags.some((t) => t.tag_id === tagId)) {
      updateFormData({
        tags: [...currentTags, selectedTag],
      });
    }
  };

  const handleRemoveTag = (tagId) => {
    const currentTags = Array.isArray(formData.tags) ? formData.tags : [];
    updateFormData({
      tags: currentTags.filter((t) => t.tag_id !== tagId),
    });
  };

  const handleTagCreated = () => {
    mutateTags();
    toast.success("Tag created successfully! You can now select it from the list.");
  };

  return (
    <>
      <LeadFormSection
        title="Follow-up"
        description="Plan your next steps and follow-up actions"
      >
        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Next Follow Up</label>
          <FollowUpDateTimeInput
            value={formData.next_follow_up_date || ""}
            onChange={(next) => updateFormData({ next_follow_up_date: next })}
          />
        </div>

        <LeadFormSelect
          label="Next Action"
          value={formData.next_action || ""}
          options={NEXT_ACTION_OPTIONS}
          placeholder="Select next action"
          onChange={(value) => updateFormData({ next_action: value })}
        />

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Detailed Next Action</label>
          <textarea
            value={formData.detailed_next_action || ""}
            onChange={(e) => {
              const next = e.target.value.slice(0, DETAILED_NEXT_ACTION_MAX_LENGTH);
              updateFormData({ detailed_next_action: next });
            }}
            placeholder="Add context for the next step..."
            rows={3}
            className="w-full resize-none rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-100"
          />
          <p className="mt-1 text-right text-xs text-gray-400">
            {detailedLength} / {DETAILED_NEXT_ACTION_MAX_LENGTH}
          </p>
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>Notes</label>
          <textarea
            value={formData.notes || ""}
            onChange={(e) => updateFormData({ notes: e.target.value })}
            placeholder="Add notes about this lead…"
            rows={4}
            className="w-full resize-none rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-100"
          />
        </div>

        <div>
          <label className={LEAD_FORM_LABEL_CLASS}>
            Preferred Mode of Communication
          </label>
          <PreferredContactTiles
            value={formData.preferred_contact_method || "email"}
            onChange={(value) =>
              updateFormData({ preferred_contact_method: value })
            }
          />
        </div>

        <LeadFormSelect
          label="Reminder"
          value={formData.follow_up_reminder || ""}
          options={FOLLOW_UP_REMINDER_OPTIONS}
          placeholder="Select reminder"
          onChange={(value) => updateFormData({ follow_up_reminder: value })}
        />

        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="consent"
            checked={formData.consent_given}
            onChange={(e) =>
              updateFormData({ consent_given: e.target.checked })
            }
            className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-gray-200"
          />
          <label htmlFor="consent" className="text-sm text-gray-700">
            Consent given for follow-up communication
          </label>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className={LEAD_FORM_LABEL_CLASS}>Custom Tags</label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsTagFormOpen(true)}
              className="mb-2 h-7 shrink-0 px-2 text-xs text-gray-600 hover:bg-gray-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Tag
            </Button>
          </div>
          {formData.tags &&
            Array.isArray(formData.tags) &&
            formData.tags.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {formData.tags.map((tag) => (
                  <div
                    key={tag.tag_id}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                    style={{
                      backgroundColor: tag.color + "20",
                      color: tag.color,
                      border: `1px solid ${tag.color}`,
                    }}
                  >
                    {tag.title}
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag.tag_id)}
                      className="hover:opacity-70"
                    >
                      <HiOutlineXMark className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={leadFormSelectButtonClass()}>
                <span className="text-sm text-gray-500">Select existing tag…</span>
                <HiOutlineChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-[var(--radix-dropdown-menu-trigger-width)]"
            >
              {availableTags
                .filter((tag) => {
                  const currentTags = Array.isArray(formData.tags)
                    ? formData.tags
                    : [];
                  return !currentTags.some((t) => t.tag_id === tag.tag_id);
                })
                .map((tag) => (
                  <button
                    key={tag.tag_id}
                    type="button"
                    onClick={() => handleSelectTag(tag.tag_id)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent"
                  >
                    <div
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    {tag.title}
                  </button>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </LeadFormSection>
      <TagForm
        open={isTagFormOpen}
        onOpenChange={setIsTagFormOpen}
        workspaceId={workspaceId || ""}
        onSuccess={handleTagCreated}
        showButton={false}
      />
    </>
  );
}
