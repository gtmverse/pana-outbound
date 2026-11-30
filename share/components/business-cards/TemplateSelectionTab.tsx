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
    <div className="flex flex-col gap-6 p-8">
      <div className="mb-2">
        <h2 className="text-2xl font-semibold text-gray-900">
          Pick a card style
        </h2>
      </div>
      <div className="grid grid-cols-1 gap-4">
        {BUSINESS_CARD_TEMPLATES.map((template) => {
          const isSelected = selectedTemplate.id === template.id;

          return (
            <button
              key={template.id}
              type="button"
              onClick={() => onSelectTemplate(template)}
              className={`flex w-full cursor-pointer items-center gap-4 rounded-lg border-2 p-4 transition-all outline-none focus:outline-none focus:ring-0 ${
                isSelected
                  ? "border-primary bg-primary/10"
                  : "border-gray-200 hover:border-primary/40"
              }`}
            >
              <TemplateThumbnail
                template={template}
                colors={isSelected ? selectedColors : undefined}
                companyLogoUrl={workspaceLogoUrl}
                className="shrink-0"
              />
              <span
                className={`text-sm font-medium ${
                  isSelected ? "text-primary" : "text-gray-700"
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
