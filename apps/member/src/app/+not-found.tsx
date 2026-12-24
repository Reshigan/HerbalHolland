// A link the app has no screen for (herbalholland://anything) opens the app itself, never Expo's "Unmatched Route".
import { Redirect } from "expo-router";

export default function NotFound() {
  return <Redirect href="/" />;
}
