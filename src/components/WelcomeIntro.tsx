import { useCallback, useEffect, useRef, useState } from 'react';
import { Appearance, Dimensions, Image, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';

import { Aurora } from '@/components/Aurora';
import { holdWelcomeAnimation, Logo, WelcomeRipples } from '@/components/Brand';
import { AppText } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { hasPendingRecord, onAutoRecord } from '@/lib/record-signal';
import { frameInOverlay, splashBackground, splashLogoFrame, type SplashFrame } from '@/lib/splash-frame';
import { useTheme } from '@/theme/ThemeProvider';
import { isRecordLink } from '../../shared/parse/links';
import mark from '../../assets/brand/logo-1024.png';

const HOLD_MS = 2200;
const MOVE_MS = 720;
const FADE_MS = 380;
const WELCOME_MARK = 128;
/** Longest the splash waits for the account to load before showing the app anyway. */
const READY_WAIT_MS = 5000;

type Phase = 'match' | 'play' | 'leave' | 'gone';

function sameFrame(a: SplashFrame | null, b: SplashFrame) {
  return !!a && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

function roundFrame(frame: SplashFrame): SplashFrame {
  return {
    left: Math.round(frame.left),
    top: Math.round(frame.top),
    width: Math.round(frame.width),
    height: Math.round(frame.height),
  };
}

/**
 * The full logo-and-name intro plays only until the first onboarding is done.
 * After that, the splash stays until the account has loaded and then fades
 * straight into the app, so a normal launch does not wait for the animation.
 *
 * First frame copies the native splash (full-screen color, same logo, same
 * box). The native splash stays up until that frame has laid out and the
 * image has loaded. Only then does the logo travel into the welcome stack
 * and the TalkTray letters play, the same logo-plus-name intro as before
 * the native-splash match.
 */
export function WelcomeIntro() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { ready, onboardingDone } = useApp();
  const insets = useSafeAreaInsets();
  const rootRef = useRef<View>(null);
  const slotRef = useRef<View>(null);
  const hidden = useRef(false);
  const [scheme, setScheme] = useState(Appearance.getColorScheme());
  const [splashBox, setSplashBox] = useState<SplashFrame | null>(() => {
    const screen = Dimensions.get('screen');
    return roundFrame(
      splashLogoFrame({
        screenWidth: screen.width || Dimensions.get('window').width,
        screenHeight: screen.height || Dimensions.get('window').height,
      }),
    );
  });
  const [slotBox, setSlotBox] = useState<SplashFrame | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [skipIntro, setSkipIntro] = useState(() => hasPendingRecord());
  const [waitedEnough, setWaitedEnough] = useState(false);
  const appReady = ready || waitedEnough;
  const quick = skipIntro || onboardingDone;
  const [phase, setPhase] = useState<Phase>('match');
  const [traveling, setTraveling] = useState(false);
  const [showName, setShowName] = useState(false);
  const progress = useSharedValue(0);
  const veil = useSharedValue(1);
  const left = useSharedValue(0);
  const top = useSharedValue(0);
  const boxW = useSharedValue(0);
  const boxH = useSharedValue(0);

  useEffect(() => {
    holdWelcomeAnimation();
    const sub = Appearance.addChangeListener(({ colorScheme }) => setScheme(colorScheme));
    return () => sub.remove();
  }, []);

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    root.measureInWindow((x, y, width, height) => {
      const screen = Dimensions.get('screen');
      const frame = splashLogoFrame({
        screenWidth: screen.width || width,
        screenHeight: screen.height || height,
      });
      const nextSplash = roundFrame(frameInOverlay(frame, { x, y }));
      setSplashBox((current) => (sameFrame(current, nextSplash) ? current : nextSplash));
      slotRef.current?.measureInWindow((sx, sy, sw, sh) => {
        if (sw <= 0 || sh <= 0) return;
        const nextSlot = roundFrame({ left: sx - x, top: sy - y, width: sw, height: sh });
        setSlotBox((current) => (sameFrame(current, nextSlot) ? current : nextSlot));
      });
    });
  }, []);

  const hideNative = useCallback(() => {
    if (hidden.current) return Promise.resolve();
    hidden.current = true;
    return SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  useEffect(() => {
    const failsafe = setTimeout(hideNative, 4000);
    const stopWaiting = setTimeout(() => setWaitedEnough(true), READY_WAIT_MS);
    return () => {
      clearTimeout(failsafe);
      clearTimeout(stopWaiting);
    };
  }, [hideNative]);

  useEffect(() => {
    let alive = true;
    const stop = onAutoRecord(() => setSkipIntro(true));
    void Linking.getInitialURL().then((url) => {
      if (alive && isRecordLink(url)) setSkipIntro(true);
    });
    return () => {
      alive = false;
      stop();
    };
  }, []);

  useEffect(() => {
    if (phase !== 'match' || !splashBox || !imageLoaded || !appReady) return;
    const giveUp = setTimeout(() => {
      hideNative();
      setPhase('leave');
    }, 800);
    return () => clearTimeout(giveUp);
  }, [appReady, hideNative, imageLoaded, phase, splashBox]);

  useEffect(() => {
    if (phase !== 'match' || !splashBox || !imageLoaded || !slotBox || !appReady) return;
    let cancel = false;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (cancel) return;
        // Seed the animated box at the native frame before the splash comes down.
        left.value = splashBox.left;
        top.value = splashBox.top;
        boxW.value = splashBox.width;
        boxH.value = splashBox.height;
        setTraveling(true);
        void hideNative().then(() => {
          if (cancel) return;
          setPhase(quick ? 'leave' : 'play');
        });
      });
    });
    return () => {
      cancel = true;
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [appReady, boxH, boxW, hideNative, imageLoaded, left, phase, quick, slotBox, splashBox, top]);

  useEffect(() => {
    if (phase !== 'play' || !slotBox) return;
    // Start on the next frame so the phase change cannot cancel this animation.
    const frame = requestAnimationFrame(() => {
      const easing = Easing.out(Easing.cubic);
      left.value = withTiming(slotBox.left, { duration: MOVE_MS, easing });
      top.value = withTiming(slotBox.top, { duration: MOVE_MS, easing });
      boxW.value = withTiming(slotBox.width, { duration: MOVE_MS, easing });
      boxH.value = withTiming(slotBox.height, { duration: MOVE_MS, easing });
      progress.value = withTiming(1, { duration: MOVE_MS, easing });
    });
    return () => cancelAnimationFrame(frame);
  }, [boxH, boxW, left, phase, progress, slotBox, top]);

  useEffect(() => {
    if (phase !== 'play') return;
    // The logo travels onto the Aurora first. The TalkTray letters start only
    // after that, so the matched native frame never shows the wordmark.
    const name = setTimeout(() => setShowName(true), MOVE_MS);
    return () => clearTimeout(name);
  }, [phase]);

  useEffect(() => {
    if (!showName) return;
    const hold = setTimeout(() => setPhase('leave'), HOLD_MS);
    return () => clearTimeout(hold);
  }, [showName]);

  useEffect(() => {
    if (!skipIntro || phase === 'match' || phase === 'leave' || phase === 'gone') return;
    const frame = requestAnimationFrame(() => setPhase('leave'));
    return () => cancelAnimationFrame(frame);
  }, [phase, skipIntro]);

  useEffect(() => {
    if (phase !== 'leave') return;
    const duration = quick ? 200 : FADE_MS;
    veil.value = withTiming(0, { duration });
    const done = setTimeout(() => setPhase('gone'), duration);
    return () => clearTimeout(done);
  }, [phase, quick, veil]);

  const logoStyle = useAnimatedStyle(() => ({
    left: left.value,
    top: top.value,
    width: boxW.value,
    height: boxH.value,
  }));
  const solidStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  const contentStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const veilStyle = useAnimatedStyle(() => ({ opacity: veil.value }));

  if (phase === 'gone') return null;
  const splashStyle = splashBox
    ? { left: splashBox.left, top: splashBox.top, width: splashBox.width, height: splashBox.height }
    : null;

  return (
    <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: 40 }, veilStyle]}>
      <View
        ref={rootRef}
        accessibilityViewIsModal
        collapsable={false}
        onLayout={measure}
        pointerEvents="box-none"
        style={StyleSheet.absoluteFill}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Aurora>
            <View />
          </Aurora>
        </View>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: splashBackground(scheme) }, solidStyle]}
        />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, contentStyle]}>
          <View style={styles.center} collapsable={false}>
            <View style={[styles.skip, { top: insets.top + 8 }]}>
              <AppText weight="semibold" color={colors.muted} style={styles.skipLabel}>
                {t('skip')}
              </AppText>
            </View>
            <Logo
              size={WELCOME_MARK}
              layout="stack"
              play={showName}
              concealWordmark
              showMark={false}
              slotRef={slotRef}
              onSlotLayout={measure}
            />
            <AppText color={colors.muted} style={[styles.subtitle, { opacity: showName ? 1 : 0 }]}>
              {t('greet.subtitle')}
            </AppText>
          </View>
        </Animated.View>
        {splashStyle ? (
          <Animated.View pointerEvents="none" style={[styles.logo, traveling ? logoStyle : splashStyle]}>
            {showName ? <WelcomeRipples size={WELCOME_MARK * 0.92} play /> : null}
            <Image
              source={mark}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
              onLoad={() => setImageLoaded(true)}
              onError={() => setImageLoaded(true)}
              style={styles.logoImage}
            />
          </Animated.View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('skip')}
          onPress={() => {
            hideNative();
            setPhase('leave');
          }}
          style={StyleSheet.absoluteFill}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  skip: {
    position: 'absolute',
    left: 20,
    right: 20,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  skipLabel: { textAlign: 'right' },
  subtitle: { marginTop: 16, textAlign: 'center', alignSelf: 'stretch' },
  logo: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  logoImage: { width: '100%', height: '100%' },
});
