"use client";
import { useSyncExternalStore } from "react";

const never = () => () => {};
/** Inside the phone app's web view (<html data-native>, set by the app before the page loads). False on the server. */
export const useNative = () => useSyncExternalStore(never, () => !!document.documentElement.dataset.native, () => false);
