import { AudioLines, ChevronUp, Lock, Mic } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View, type Insets } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/primitives';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import mark from '../../assets/brand/logo-1024.png';

/** How far up (pt) the finger has to slide while holding to lock the take. */
export const LOCK_DISTANCE = 72;
/** A press released sooner than this is a tap, not a hold: the take goes on hands-free. */
const TAP_MS = 300;

type Press = 'none' | 'hold' | 'stop';

export function RecordOrb({
  size = 188,
  recording = false,
  processing = false,
  label,
  variant = 'mic',
  accessibilityLabel = 'Record',
  hitSlop = 0,
  touchWidth,
  touchHeight,
  locked = false,
  onHoldStart,
  onHoldEnd,
  onLock,
  onTap,
  onStop,
  onToggle,
  onHoldChange,
}: {
  size?: number;
  recording?: boolean;
  /** Softer pulse while a take is being sorted. Does not show the recording bars. */
  processing?: boolean;
  label?: string;
  variant?: 'mic' | 'logo';
  accessibilityLabel?: string;
  /** Extra touch padding around the visual. The artwork stays the same size. */
  hitSlop?: number | Insets;
  /** Explicit touch box. Wider than `size` extends to the sides; taller extends below the artwork. */
  touchWidth?: number;
  touchHeight?: number;
  /** The take keeps going without a finger on the button. A tap sends it. */
  locked?: boolean;
  /** Finger went down while idle: start a take that lasts while held. */
  onHoldStart?: () => void;
  /** Finger lifted after a real hold that was not locked: send the take. */
  onHoldEnd?: () => void;
  /** Finger slid up far enough while holding: keep recording after it lifts. */
  onLock?: () => void;
  /** Finger lifted too soon to count as a hold: keep recording until the next tap. */
  onTap?: () => void;
  /** Tap while a take runs on its own (locked or started hands-free): send it. */
  onStop?: () => void;
  /** Screen readers cannot hold, so their activate action starts or stops a take. */
  onToggle?: () => void;
  /** True while a finger holds the button, so a scroll view around it can stay still. */
  onHoldChange?: (holding: boolean) => void;
}) {
  const { colors, scheme } = useTheme();
  const pulse = useSharedValue(0);
  const mode = useSharedValue(0);
  const drag = useSharedValue(0);
  const [holding, setHolding] = useState(false);
  const press = useRef<Press>('none');
  const downAt = useRef(0);
  const lockedNow = useRef(false);
  const startY = useRef(0);

  // The record button owns the touch from finger down to finger up (the responder system),
  // so a slide up to lock never turns into a page scroll or a tap on something else.
  const handleBegin = (pageY: number) => {
    startY.current = pageY;
    lockedNow.current = false;
    drag.set(0);
    if (recording || locked) {
      press.current = 'stop';
      return;
    }
    if (processing) {
      press.current = 'none';
      return;
    }
    press.current = 'hold';
    downAt.current = Date.now();
    haptic('medium');
    setHolding(true);
    onHoldChange?.(true);
    onHoldStart?.();
  };

  const handleMove = (pageY: number) => {
    const translationY = pageY - startY.current;
    if (press.current !== 'hold' || lockedNow.current) return;
    drag.set(Math.min(0, Math.max(translationY, -LOCK_DISTANCE)));
    if (translationY <= -LOCK_DISTANCE) {
      lockedNow.current = true;
      haptic('success');
      setHolding(false);
      onLock?.();
    }
  };

  const handleEnd = () => {
    const kind = press.current;
    press.current = 'none';
    drag.set(withTiming(0, { duration: 160 }));
    if (kind === 'stop') {
      haptic('medium');
      onStop?.();
      return;
    }
    if (kind !== 'hold') return;
    setHolding(false);
    onHoldChange?.(false);
    if (lockedNow.current) return;
    if (Date.now() - downAt.current < TAP_MS) {
      haptic('light');
      onTap?.();
      return;
    }
    haptic('success');
    onHoldEnd?.();
  };

  const lockHint = useAnimatedStyle(() => ({
    transform: [{ translateY: drag.get() * 0.6 }],
    opacity: 1 - (Math.abs(drag.get()) / LOCK_DISTANCE) * 0.5,
  }));

  useEffect(() => {
    mode.value = recording ? 1 : processing ? 2 : 0;
    if (recording) {
      pulse.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), -1, false);
      return;
    }
    if (processing) {
      pulse.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.quad) }), -1, true);
      return;
    }
    pulse.value = withTiming(0, { duration: 240 });
  }, [mode, processing, pulse, recording]);

  const ring = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * (mode.value === 1 ? 0.16 : 0.08) }],
    opacity: mode.value === 1 ? 0.55 * (1 - pulse.value) : mode.value === 2 ? 0.28 + pulse.value * 0.2 : 0.35,
  }));
  const ringTwo = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * (mode.value === 1 ? 0.28 : 0.14) }],
    opacity: mode.value === 1 ? 0.28 * (1 - pulse.value) : mode.value === 2 ? 0.12 + pulse.value * 0.12 : 0.18,
  }));

  const pad = typeof hitSlop === 'number' ? { top: hitSlop, right: hitSlop, bottom: hitSlop, left: hitSlop } : { top: 0, right: 0, bottom: 0, left: 0, ...hitSlop };
  const explicit = touchWidth != null || touchHeight != null;
  const boxW = explicit ? (touchWidth ?? size) : size + pad.left + pad.right;
  const boxH = explicit ? (touchHeight ?? size) : size + pad.top + pad.bottom;
  const core = size * (variant === 'logo' ? 0.78 : 0.62);

  const orbTop = explicit ? 0 : pad.top;
  const pillBg = scheme === 'dark' ? 'rgba(0,0,0,0.78)' : 'rgba(24, 16, 48, 0.82)';

  return (
    <View pointerEvents="box-none" style={{ width: boxW, height: boxH, alignItems: 'center' }}>
      {holding && !locked ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.lockHint, { top: orbTop - 70, backgroundColor: pillBg }, lockHint]}
        >
          <Lock color="#FFFFFF" size={16} strokeWidth={2.4} />
          <ChevronUp color="#FFFFFF" size={16} strokeWidth={2.4} />
        </Animated.View>
      ) : null}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: explicit ? 0 : pad.top,
          left: (boxW - size) / 2,
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Animated.View
          style={[
            styles.ring,
            ringTwo,
            { width: size, height: size, borderColor: scheme === 'dark' ? 'rgba(196,181,253,0.35)' : 'rgba(255,255,255,0.7)' },
          ]}
        />
        <Animated.View
          style={[
            styles.ring,
            ring,
            {
              width: size * 0.82,
              height: size * 0.82,
              borderColor: scheme === 'dark' ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.9)',
            },
          ]}
        />
        <View
          style={[
            styles.core,
            {
              width: core,
              height: core,
              backgroundColor: scheme === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.78)',
              borderColor: scheme === 'dark' ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.95)',
              shadowColor: colors.shadow,
            },
          ]}
        >
          {variant === 'logo' ? (
            <Image source={mark} accessibilityIgnoresInvertColors style={{ width: size * 0.5, height: size * 0.5 }} resizeMode="contain" />
          ) : (
            <>
              <Mic color={colors.primary} size={size * 0.22} strokeWidth={2.2} />
              {recording ? <Bars /> : <AudioLines color={colors.primary} size={18} strokeWidth={2.4} />}
            </>
          )}
          {recording && locked ? (
            <View style={[styles.lockBadge, { backgroundColor: pillBg }]}>
              <Lock color="#FFFFFF" size={12} strokeWidth={2.6} />
            </View>
          ) : null}
          {label ? (
            <View
              style={{
                position: 'absolute',
                bottom: 10,
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 99,
                backgroundColor: scheme === 'dark' ? 'rgba(0,0,0,0.78)' : 'rgba(24, 16, 48, 0.82)',
              }}
            >
              <AppText size={12} weight="bold" color="#FFFFFF">
                {label}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected: recording }}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'activate') onToggle?.();
        }}
        testID="record-orb"
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(event) => handleBegin(event.nativeEvent.pageY)}
        onResponderMove={(event) => handleMove(event.nativeEvent.pageY)}
        onResponderRelease={handleEnd}
        onResponderTerminate={handleEnd}
        style={styles.hit}
      />
    </View>
  );
}

function Bars() {
  const { colors } = useTheme();
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1, false);
  }, [t]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 16 }}>
      {[0, 1, 2, 3, 4].map((index) => (
        <Bar key={index} index={index} progress={t} color={colors.primary} />
      ))}
    </View>
  );
}

function Bar({
  index,
  progress,
  color,
}: {
  index: number;
  progress: { value: number };
  color: string;
}) {
  const style = useAnimatedStyle(() => {
    const phase = (progress.value + index * 0.16) % 1;
    const height = 4 + Math.abs(Math.sin(phase * Math.PI)) * 12;
    return { height };
  });
  return <Animated.View style={[{ width: 3, borderRadius: 99, backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  core: {
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  lockHint: {
    position: 'absolute',
    alignSelf: 'center',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 99,
  },
  lockBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hit: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
});
