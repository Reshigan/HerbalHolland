// One codebase, three builds. HH_BUILD picks which:
//   play   Google Play: Rewards only (Play does not allow ordering cannabis products). The web app keeps the shop out.
//   full   iOS, and the Android download from shop.herbalholland.com: the whole member app, shop included.
import type { ExpoConfig } from "expo/config";

const build = process.env.HH_BUILD === "play" ? "play" : "full";
const ink = "#0c0a09";

const config: ExpoConfig = {
  name: "Herbal Holland",
  slug: "herbal-holland",
  version: "2.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "herbalholland",
  userInterfaceStyle: "dark",
  backgroundColor: ink,
  ios: {
    bundleIdentifier: "com.herbalholland.app",
    buildNumber: "1",
    supportsTablet: false,
    infoPlist: {
      NSCameraUsageDescription: "Take a photo to add to a return, a review or a message to us.",
      NSPhotoLibraryUsageDescription: "Choose a photo to add to a return, a review or a message to us.",
      NSLocationWhenInUseUsageDescription: "Find the Herbal Holland store nearest to you.",
      ITSAppUsesNonExemptEncryption: false,
    },
    associatedDomains: ["applinks:shop.herbalholland.com"],
  },
  android: {
    // The Play listing keeps its id; the direct download is its own app so both can never fight over one install.
    package: build === "play" ? "com.herbalholland.app" : "com.herbalholland.member",
    versionCode: 100,
    permissions: ["ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION"], // "Near me" on the stores page
    adaptiveIcon: { backgroundColor: ink, foregroundImage: "./assets/images/icon.png" },
  },
  plugins: [
    "expo-router",
    ["expo-notifications", { color: "#f5913c" }],
    ["expo-splash-screen", { backgroundColor: ink, image: "./assets/images/icon.png", imageWidth: 120 }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  extra: { build, eas: { projectId: process.env.EAS_PROJECT_ID } },
};
export default config;
