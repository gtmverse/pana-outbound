import { getAppEnvironment } from "./appEnvironment";

const IOS_TEAM_ID_DEFAULT = "SW56R9TNR4";

const BUNDLE_PRESETS = {
  development: "com.mathiverse.panaevents.dev",
  production: "com.mathiverse.panaevents",
};

const BUSINESS_CARD_COMPONENT = {
  "/": "/bc/*",
  comment: "Matches business card routes safely",
};

/**
 * Apple App Site Association (Universal Links).
 * Env overrides: IOS_TEAM_ID, IOS_BUNDLE_ID, IOS_APP_ID (full TEAM_ID.BUNDLE_ID).
 */
export function getIosAppSiteAssociation() {
  const teamId = process.env.IOS_TEAM_ID?.trim() || IOS_TEAM_ID_DEFAULT;
  const bundleId =
    process.env.IOS_BUNDLE_ID?.trim() ||
    BUNDLE_PRESETS[getAppEnvironment()];
  const appId =
    process.env.IOS_APP_ID?.trim() || `${teamId}.${bundleId}`;

  return {
    applinks: {
      apps: [],
      details: [
        {
          appIDs: [appId],
          components: [BUSINESS_CARD_COMPONENT],
        },
      ],
    },
  };
}
