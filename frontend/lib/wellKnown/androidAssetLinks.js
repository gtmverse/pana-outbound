import { getAppEnvironment } from "./appEnvironment";

/** Shared SHA-256 cert fingerprints (debug + release) for Mathiverse Android apps. */
export const ANDROID_SHA256_FINGERPRINTS = [
  "fa:c6:17:45:dc:09:03:78:6f:b9:ed:e6:2a:96:2b:39:9f:73:48:f0:bb:6f:89:9b:83:32:66:75:91:03:3b:9c",
  "26:86:25:78:54:1b:a5:2a:48:c8:38:54:32:6a:96:c2:bd:45:4e:7d:92:21:2a:73:09:ca:7f:3c:69:4d:34:29",
  "09:0a:9e:13:5e:1b:9e:52:a6:b6:c9:cf:9a:cc:e5:ca:2d:0b:dc:42:50:79:74:0f:a4:03:6a:c1:31:24:d5:5d",
  "92:08:b7:a5:2a:6c:4f:79:1f:2c:54:77:34:fe:40:a8:02:cc:5e:60:e0:f0:c4:cb:9b:a4:75:a0:4d:f9:1c:54",
  "92:08:B7:A5:2A:6C:4F:79:1F:2C:54:77:34:FE:40:A8:02:CC:5E:60:E0:F0:C4:CB:9B:A4:75:A0:4D:F9:1C:54",
];

const PRESETS = {
  development: {
    package_name: "com.mathiverse.panaevents.dev",
    sha256_cert_fingerprints: ANDROID_SHA256_FINGERPRINTS,
  },
  production: {
    package_name: "com.mathiverse.panaevents",
    sha256_cert_fingerprints: ANDROID_SHA256_FINGERPRINTS,
  },
};

function parseFingerprints(raw) {
  if (!raw) return null;
  const list = raw
    .split(",")
    .map((f) => f.trim().toLowerCase())
    .filter(Boolean);
  return list.length > 0 ? list : null;
}

/**
 * Android digital asset links JSON array.
 * Env overrides: ANDROID_PACKAGE_NAME, ANDROID_SHA256_FINGERPRINT (comma-separated).
 */
export function getAndroidAssetLinks() {
  const preset = PRESETS[getAppEnvironment()];
  const packageName =
    process.env.ANDROID_PACKAGE_NAME?.trim() || preset.package_name;
  const fingerprints =
    parseFingerprints(process.env.ANDROID_SHA256_FINGERPRINT) ||
    preset.sha256_cert_fingerprints;

  if (!packageName || fingerprints.length === 0) {
    return [];
  }

  return [
    {
      relation: [
        "delegate_permission/common.handle_all_urls",
        "delegate_permission/common.get_login_creds",
      ],
      target: {
        namespace: "android_app",
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}
