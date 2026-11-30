/** Layout recipe — AI picks recipe id; engine resolves full composition. */

export type RecipeAlign = "left" | "center";

export type RecipeBackgroundType = "photo" | "solid" | "gradient";

export type RecipeFrameId = "FramePhotoHero" | "FrameLightClean" | "FrameLightGradient";

export type RecipeSectionId =
  | "BrandRowLight"
  | "HeadlineHeroLight"
  | "SubheadLight"
  | "SpacerFlex"
  | "CtaBottomLeft"
  | "CtaBottomCenter";

export type SocialCardRecipe = {
  id: string;
  label: string;
  template_id: string;
  frame: RecipeFrameId;
  background: RecipeBackgroundType;
  align: RecipeAlign;
  sections: RecipeSectionId[];
};

export type SocialCardRecipeRef = {
  id: string;
};
