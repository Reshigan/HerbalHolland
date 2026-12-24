// The Herbal Holland mark: open ring, tower, windmill flower. Same paths as the web app's logo; the flower can turn.
import { useEffect } from "react";
import Animated, { Easing, useAnimatedProps, useSharedValue, withRepeat, withTiming, useReducedMotion } from "react-native-reanimated";
import Svg, { Circle, G, Path } from "react-native-svg";

const PETAL = "M5 0 C 11 -9.5, 23 -9.5, 29 -1.5 C 23 4.5, 13 6.5, 5 0 Z";
const AG = Animated.createAnimatedComponent(G);

export function Mark({ size = 32, color, spin = false }: { size?: number; color: string; spin?: boolean }) {
  const turn = useSharedValue(0);
  const still = useReducedMotion();
  useEffect(() => {
    if (spin && !still) turn.value = withRepeat(withTiming(360, { duration: 14_000, easing: Easing.linear }), -1);
  }, [spin, still, turn]);
  const props = useAnimatedProps(() => ({ rotation: turn.value }));
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Herbal Holland">
      <G fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M 36.2 82.6 A 40 40 0 1 1 63.8 82.6" strokeWidth={5.5} />
        <Path d="M 33 91 L 50 44.5 L 67 91" strokeWidth={5.5} />
        <AG animatedProps={props} originX={50} originY={40}>
          <G x={50} y={40}>
            {[45, 135, 225, 315].map((r) => <Path key={r} d={PETAL} rotation={r - 90} strokeWidth={3.6} />)}
            <Circle r={3.4} strokeWidth={2.4} />
            <Circle r={0.9} fill={color} stroke="none" />
          </G>
        </AG>
      </G>
    </Svg>
  );
}
