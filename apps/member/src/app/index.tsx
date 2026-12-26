// The whole app is this screen: the member web app in a web view, with the native parts around it.
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from "react";
import { AppState, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { WebView as RNWebView } from "react-native-webview";
import * as Brightness from "expo-brightness";
import * as Haptics from "expo-haptics";
import * as Notifications from "expo-notifications";
import * as SplashScreen from "expo-splash-screen";
import { useFonts, Outfit_300Light, Outfit_600SemiBold, Outfit_800ExtraBold } from "@expo-google-fonts/outfit";
import { Inter_400Regular, Inter_600SemiBold } from "@expo-google-fonts/inter";
import { Opening } from "@/components/opening";
import { Mark } from "@/components/mark";
import { INJECT, PROJECT, START, inApp, landing, parse, paying } from "@/lib/bridge";
import { C, F } from "@/lib/theme";

SplashScreen.preventAutoHideAsync();
// A notification that arrives while the app is open still shows.
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });

/** This phone's notification token for the web app's switch. Asks the system's permission only when the member turned the switch on. */
async function pushState(ask: boolean): Promise<{ state: string; token?: string }> {
  if (!PROJECT) return { state: "unavailable" };
  try {
    let p = await Notifications.getPermissionsAsync();
    if (!p.granted && ask && p.canAskAgain) p = await Notifications.requestPermissionsAsync();
    if (!p.granted) return { state: p.canAskAgain ? "undetermined" : "denied" };
    return { state: "granted", token: (await Notifications.getExpoPushTokenAsync({ projectId: PROJECT })).data };
  } catch {
    return { state: "unavailable" }; // no push on this device (a simulator, or no Google services)
  }
}
// ponytail: react-native-webview 14's prop types collapse to `never` against this React Native's types, so the props
// used here are declared by hand. Drop this when the library's types catch up.
type WebRef = { goBack: () => void; reload: () => void; injectJavaScript: (js: string) => void };
type Ev<T> = { nativeEvent: T };
const WebView = RNWebView as unknown as ComponentType<Record<string, unknown> & { ref?: Ref<WebRef> }>;
const CARD = /^\/club\/?$/; // the card's QR: the till's scanner needs a bright screen

export default function App() {
  const [fonts] = useFonts({ Outfit_300Light, Outfit_600SemiBold, Outfit_800ExtraBold, Inter_400Regular, Inter_600SemiBold });
  const web = useRef<WebRef>(null);
  const [drawn, setDrawn] = useState(false);
  const [down, setDown] = useState(false);
  const [canBack, setCanBack] = useState(false);
  const usual = useRef<number | null>(null);
  // A tapped notification opens the page it is about, whether the app was open or not.
  const tapped = Notifications.useLastNotificationResponse();
  const uri = tapped ? landing(tapped.notification.request.content.data?.url) : START;
  const pay = useRef(false); // on the card payment page or the bank's 3-D Secure step after it

  useEffect(() => { if (fonts) void SplashScreen.hideAsync(); }, [fonts]);

  // Android's back button goes back in the app first.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (canBack ? (web.current?.goBack(), true) : false));
    return () => sub.remove();
  }, [canBack]);

  const bright = useCallback(async (on: boolean) => {
    try {
      if (on && usual.current == null) { usual.current = await Brightness.getBrightnessAsync(); await Brightness.setBrightnessAsync(1); }
      else if (!on && usual.current != null) { await Brightness.setBrightnessAsync(usual.current); usual.current = null; }
    } catch { /* no brightness control on this device: the card still shows */ }
  }, []);
  // Leaving the app gives the screen back as it was.
  useEffect(() => { const sub = AppState.addEventListener("change", (s) => { if (s !== "active") void bright(false); }); return () => sub.remove(); }, [bright]);

  const onMessage = useCallback((raw: string) => {
    const m = parse(raw);
    if (!m) return;
    if (m.t === "tap") void (m.strong ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success) : Haptics.selectionAsync());
    else if (m.t === "path") void bright(CARD.test(m.path));
    else if (m.t === "push") void pushState(!!m.ask).then((d) => web.current?.injectJavaScript(`dispatchEvent(new CustomEvent("hh-push",{detail:${JSON.stringify(d)}}));true;`));
  }, [bright]);

  const allow = useCallback((r: { url: string; isTopFrame?: boolean }) => {
    // Frames inside a page (the bank's 3-D Secure, the "are you human" check) load where they are. During a card
    // payment the bank's own pages stay in the app too, or the payment could never return here.
    if (r.isTopFrame === false || r.url.startsWith("about:") || inApp(r.url) || (pay.current && r.url.startsWith("https:"))) return true;
    void Linking.openURL(r.url); // maps, phone numbers, WhatsApp, TikTok: the phone's own app
    return false;
  }, []);

  if (!fonts) return <View style={s.fill} />;
  return (
    <View style={s.fill}>
      {!down && (
        <WebView
          ref={web}
          source={{ uri }}
          style={s.web}
          containerStyle={s.web}
          injectedJavaScriptBeforeContentLoaded={INJECT}
          applicationNameForUserAgent="HerbalHollandApp/2"
          onMessage={(e: Ev<{ data: string }>) => onMessage(e.nativeEvent.data)}
          onShouldStartLoadWithRequest={allow}
          onNavigationStateChange={(n: { canGoBack: boolean; url: string }) => { setCanBack(n.canGoBack); pay.current = paying(n.url, pay.current); }}
          onFileDownload={(e: Ev<{ downloadUrl: string }>) => void Linking.openURL(e.nativeEvent.downloadUrl)} // iPhone: calendar files and wallet passes
          geolocationEnabled
          onLoadEnd={() => setDrawn(true)}
          onError={() => setDown(true)}
          onHttpError={(e: Ev<{ statusCode: number }>) => { if (e.nativeEvent.statusCode >= 500 && !drawn) setDown(true); }}
          onContentProcessDidTerminate={() => web.current?.reload()}
          sharedCookiesEnabled
          domStorageEnabled
          allowsBackForwardNavigationGestures
          allowsInlineMediaPlayback
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          overScrollMode="never"
          bounces={false}
          decelerationRate={Platform.OS === "ios" ? "normal" : undefined}
          setSupportMultipleWindows={false}
          textZoom={100}
        />
      )}
      {down && (
        <View style={[s.fill, s.centre]}>
          <Mark size={72} color={C.brand} />
          <Text style={s.h}>No connection</Text>
          <Text style={s.p}>Your card and the shop need a signal. Check your connection and try again.</Text>
          <Pressable style={s.btn} accessibilityRole="button" onPress={() => { setDrawn(false); setDown(false); }}>
            <Text style={s.btnText}>Try again</Text>
          </Pressable>
        </View>
      )}
      <Opening done={drawn || down} />
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.black },
  web: { flex: 1, backgroundColor: C.black },
  centre: { alignItems: "center", justifyContent: "center", padding: 32 },
  h: { fontFamily: F.semi, color: C.white, fontSize: 24, marginTop: 24 },
  p: { fontFamily: F.body, color: C.ink300, fontSize: 15, lineHeight: 22, textAlign: "center", marginTop: 8, maxWidth: 300 },
  btn: { marginTop: 28, backgroundColor: C.brand, borderRadius: 999, minHeight: 52, minWidth: 180, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  btnText: { fontFamily: F.bodySemi, color: C.black, fontSize: 16 },
});
