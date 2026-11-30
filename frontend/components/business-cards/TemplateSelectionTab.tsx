import { BusinessCardTemplate, CardColors } from "./types";
import { BUSINESS_CARD_TEMPLATES } from "./templates-config";
import TemplateThumbnail from "./TemplateThumbnail";

interface TemplateSelectionTabProps {
  selectedTemplate: BusinessCardTemplate;
  onSelectTemplate: (template: BusinessCardTemplate) => void;
  selectedColors?: CardColors;
  workspaceLogoUrl?: string;
}

export default function TemplateSelectionTab({
  selectedTemplate,
  onSelectTemplate,
  selectedColors,
  workspaceLogoUrl,
}: TemplateSelectionTabProps) {
  return (
    <div className="px-6 pb-6 pt-2">
      <h2 className="text-sm font-semibold text-gray-900">Pick a card style</h2>
      <p className="mt-1 text-xs text-gray-500">
        Choose a layout for member business cards.
      </p>
      <div className="mt-4 grid grid-cols-1 gap-3">
        {BUSINESS_CARD_TEMPLATES.map((template) => {
          const isSelected = selectedTemplate.id === template.id;

          return (
            <button
              key={template.id}
              type="button"
              onClick={() => onSelectTemplate(template)}
              className={`flex w-full cursor-pointer items-center gap-4 rounded-xl border p-3.5 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                isSelected
                  ? "border-primary bg-primary/5 shadow-sm"
                  : "border-gray-200 bg-white hover:border-primary/30 hover:bg-gray-50/80"
              }`}
            >
              <TemplateThumbnail
                template={template}
                colors={isSelected ? selectedColors : undefined}
                companyLogoUrl={workspaceLogoUrl}
                className="shrink-0"
              />
              <span
                className={`text-sm font-medium leading-snug ${
                  isSelected ? "text-primary" : "text-gray-800"
                }`}
              >
                {template.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
