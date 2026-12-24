// Face ID / fingerprint lock. Only for members who turned it on (kept in the phone's secure store), and only on a phone
// that has it set up. The app locks after 5 minutes away, never while it is in use.
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

const KEY = "hh_lock";
const AWAY_MS = 5 * 60_000;
export const lockWanted = async () => (await SecureStore.getItemAsync(KEY)) === "1";
export const setLockWanted = (on: boolean) => (on ? SecureStore.setItemAsync(KEY, "1") : SecureStore.deleteItemAsync(KEY));

export function useLock() {
  const [locked, setLocked] = useState(false);
  const left = useRef<number | null>(null);
  const unlock = useCallback(async () => {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock Herbal Holland" });
    if (r.success) setLocked(false);
  }, []);
  const lock = useCallback(async () => {
    if ((await lockWanted()) && (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync())) { setLocked(true); void unlock(); }
  }, [unlock]);
  useEffect(() => {
    void lock();
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") left.current ??= Date.now();
      else { if (left.current && Date.now() - left.current > AWAY_MS) void lock(); left.current = null; }
    });
    return () => sub.remove();
  }, [lock]);
  return { locked, unlock };
}
