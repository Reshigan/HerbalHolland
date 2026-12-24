// The opening screen: the mark turning on black, the name rising under it. It covers the web view until the first
// page has drawn, then fades, so the member never sees a blank or half-loaded screen.
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { Mark } from "./mark";
import { C, F } from "@/lib/theme";

export function Opening({ done }: { done: boolean }) {
  const rise = useSharedValue(0);
  const out = useSharedValue(1);
  useEffect(() => { rise.value = withDelay(250, withTiming(1, { duration: 700, easing: Easing.out(Easing.exp) })); }, [rise]);
  useEffect(() => { if (done) out.value = withDelay(500, withTiming(0, { duration: 450 })); }, [done, out]);
  const name = useAnimatedStyle(() => ({ opacity: rise.value, transform: [{ translateY: (1 - rise.value) * 14 }] }));
  const all = useAnimatedStyle(() => ({ opacity: out.value }));
  return (
    <Animated.View pointerEvents={done ? "none" : "auto"} style={[StyleSheet.absoluteFill, s.wrap, all]} accessibilityLabel="Herbal Holland is opening">
      <Mark size={112} color={C.brand} spin />
      <Animated.View style={[s.name, name]}>
        <Text style={s.herbal}>HERBAL</Text>
        <Text style={s.holland}>HOLLAND</Text>
        <Text style={s.line}>Dutch heritage. African soil.</Text>
      </Animated.View>
    </Animated.View>
  );
}
const s = StyleSheet.create({
  wrap: { backgroundColor: C.black, alignItems: "center", justifyContent: "center" },
  name: { marginTop: 28, alignItems: "center" },
  herbal: { fontFamily: F.light, color: C.brand, fontSize: 22, letterSpacing: 6 },
  holland: { fontFamily: F.bold, color: C.brand, fontSize: 22, letterSpacing: 3, marginTop: -2 },
  line: { fontFamily: F.body, color: C.ink300, fontSize: 13, marginTop: 14 },
});
