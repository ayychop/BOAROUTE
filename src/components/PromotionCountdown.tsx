import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Txt } from '@/components/Txt';
import { useNow } from '@/hooks/useNow';
import { countdown, type CountdownTone } from '@/lib/promotions';
import { useTheme } from '@/theme/ThemeProvider';

/** A softly pulsing dot for deals in their last day; still for everything else and for Reduce Motion. */
function StatusDot({ color, pulse }: { color: string; pulse: boolean }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (!pulse || reduced) return;
    t.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => {
      cancelAnimation(t);
      t.set(0);
    };
  }, [pulse, reduced, t]);
  const style = useAnimatedStyle(() => ({ opacity: 1 - t.get() * 0.65, transform: [{ scale: 1 + t.get() * 0.25 }] }));
  return <Animated.View style={[{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }, style]} />;
}

/**
 * "Expires in 4 days" that stays true: it re-reads the clock every second, so the
 * final 24 hours tick down as hours, minutes and seconds without reopening the screen.
 */
export function PromotionCountdown({ expiresAt }: { expiresAt: number }) {
  const { palette } = useTheme();
  const now = useNow(1000);
  const c = countdown(expiresAt, now);
  const color: Record<CountdownTone, string> = { calm: palette.gold, soon: palette.warning, urgent: palette.danger, expired: palette.textFaint };
  const tone = color[c.tone];
  return (
    <View
      accessibilityRole="timer"
      accessibilityLabel={c.text}
      style={{
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: tone,
        backgroundColor: 'rgba(0,0,0,0.4)',
      }}
    >
      <StatusDot color={tone} pulse={c.tone === 'urgent'} />
      <Txt variant="strong" numberOfLines={1} style={{ color: tone, fontSize: 13.5, lineHeight: 18, fontVariant: ['tabular-nums'] }}>
        {c.text}
      </Txt>
    </View>
  );
}
