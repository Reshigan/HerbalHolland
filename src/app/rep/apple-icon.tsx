import { appIcon } from "@/components/brand/app-icon";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

// iOS home-screen icon for the wholesale app: see @/components/brand/app-icon.
export default function AppleIcon() {
  return appIcon("trade", 180, 0.17);
}
