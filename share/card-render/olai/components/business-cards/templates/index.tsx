// Vendored from olai-frontend/components/business-cards/templates/index.tsx by scripts/sync-card-render.sh — do not edit here.
import Template13 from "./Template13";
import Template14 from "./Template14";
import Template15 from "./Template15";
import Template16 from "./Template16";
import Template17 from "./Template17";
import Template18 from "./Template18";
import {
  Template21,
  Template22,
  Template23,
  Template24,
} from "./RolePortraitCard";
import { Template25 } from "./ProfileCoverCard";
import { Template26 } from "./EventConnectCard";
import {
  Template27,
  Template28,
  Template29,
  Template30,
  Template31,
  Template32,
  Template33,
  Template34,
  Template35,
  Template36,
} from "./StudioProfileCards";
import {
  Template37,
  Template38,
  Template39,
  Template40,
  Template41,
  Template42,
  Template43,
  Template44,
  Template45,
} from "./ProfileSetCards";
import { Template46, Template47, Template48, Template49, Template50 } from "./EditorialContactCards";
import { Template51, Template52, Template53, Template54, Template55, Template56, Template57, Template70, Template71, Template72, Template73 } from "./NextContactCards";
import { JSON_CARD_TEMPLATES } from "./JsonCardTemplate";
import { TemplateProps } from "../types";
import { normalizeBusinessCardLayoutId } from "../templates-config";

const TEMPLATE_COMPONENTS: Record<
  string,
  React.ComponentType<TemplateProps>
> = {
  "template-13": Template13,
  "template-14": Template14,
  "template-15": Template15,
  "template-16": Template16,
  "template-17": Template17,
  "template-18": Template18,
  "template-21": Template21,
  "template-22": Template22,
  "template-23": Template23,
  "template-24": Template24,
  "template-25": Template25,
  "template-26": Template26,
  "template-27": Template27,
  "template-28": Template28,
  "template-29": Template29,
  "template-30": Template30,
  "template-31": Template31,
  "template-32": Template32,
  "template-33": Template33,
  "template-34": Template34,
  "template-35": Template35,
  "template-36": Template36,
  "template-37": Template37,
  "template-38": Template38,
  "template-39": Template39,
  "template-40": Template40,
  "template-41": Template41,
  "template-42": Template42,
  "template-43": Template43,
  "template-44": Template44,
  "template-45": Template45,
  "template-46": Template46,
  "template-47": Template47,
  "template-48": Template48,
  "template-49": Template49,
  "template-50": Template50,
  "template-51": Template51,
  "template-52": Template52,
  "template-53": Template53,
  "template-54": Template54,
  "template-55": Template55,
  "template-56": Template56,
  "template-57": Template57,
  "template-70": Template70,
  "template-71": Template71,
  "template-72": Template72,
  "template-73": Template73,
  // Drawn from the layered JSON designs in ./editable-business-cards
  ...JSON_CARD_TEMPLATES,
};

export function getTemplateComponent(templateId: string) {
  const id = normalizeBusinessCardLayoutId(templateId);
  return TEMPLATE_COMPONENTS[id] || Template13;
}

export {
  Template13,
  Template14,
  Template15,
  Template16,
  Template17,
  Template18,
  Template21,
  Template22,
  Template23,
  Template24,
  Template25,
  Template26,
};
