import { Mic } from 'lucide-react-native';
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { AppText, GlassCard } from '@/components/ui/primitives';
import { useTheme } from '@/theme/ThemeProvider';

/** A stand-in item while the take is still being turned into tasks. */
export function ProcessingCard({ title, body }: { title: string; body: string }) {
  const { colors } = useTheme();
  const glow = useSharedValue(0.45);
  useEffect(() => {
    glow.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [glow]);
  const icon = useAnimatedStyle(() => ({ opacity: glow.value }));

  return (
    <GlassCard padding={14}>
      <View accessibilityRole="text" accessibilityLabel={`${title}. ${body}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Animated.View
          style={[
            {
              width: 44,
              height: 44,
              borderRadius: 16,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.task.tile,
            },
            icon,
          ]}
        >
          <Mic color={colors.task.icon} size={20} strokeWidth={2.3} />
        </Animated.View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <AppText weight="bold">{title}</AppText>
          <AppText size={13} color={colors.muted}>
            {body}
          </AppText>
        </View>
      </View>
    </GlassCard>
  );
}
