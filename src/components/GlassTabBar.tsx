import { BlurView } from 'expo-blur';
import { CircleCheck, CircleUser, House, NotebookPen } from 'lucide-react-native';
import { PixelRatio, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCapture } from '@/capture/CaptureProvider';
import { useProcessingStage } from '@/capture/useProcessingStage';
import { RecordOrb } from '@/components/RecordOrb';
import { AppText } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { formatDuration } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { contentClearance, recordClusterWidth, tabBarBlockHeight } from '@/lib/layout';
import { useTheme } from '@/theme/ThemeProvider';

const CAPTURE_SIZE = 112;

/** Scroll space that clears the floating bar and the logo button that rises above it. */
export function tabBarClearance(bottomInset: number): number {
  return contentClearance(bottomInset, PixelRatio.getFontScale()) - 28 + CAPTURE_SIZE / 2;
}

const ICONS = {
  home: House,
  tasks: CircleCheck,
  notes: NotebookPen,
  profile: CircleUser,
} as const;

type TabRoute = { key: string; name: string };

type TabBarProps = {
  state: { index: number; routes: TabRoute[] };
  navigation: {
    emit: (event: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean };
    navigate: (name: string) => void;
  };
};

export function GlassTabBar({ state, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { colors, scheme } = useTheme();
  const { t } = useI18n();
  const capture = useCapture();
  const stage = useProcessingStage(capture.busy && !capture.isRecording);
  // Home shows these hints and errors under its own record button already. Drawing them
  // here too put a second copy over the home screen's cards.
  const onHome = state.routes[state.index]?.name === 'home';
  const barHeight = tabBarBlockHeight(PixelRatio.getFontScale());
  const tabs = state.routes.filter((route) => route.name !== 'record' && route.name !== 'inbox');
  const mid = Math.ceil(tabs.length / 2);
  const cluster = recordClusterWidth(Math.max(0, width - 32), CAPTURE_SIZE, Math.max(tabs.length, 1));
  const columnHeight = CAPTURE_SIZE / 2 + barHeight;
  const renderTab = (route: TabRoute) => {
    const index = state.routes.findIndex((item) => item.key === route.key);
    const focused = state.index === index;
    const label = t(`tabs.${route.name}`);
    const Icon = ICONS[route.name as keyof typeof ICONS] ?? House;
    const onPress = () => {
      haptic('select');
      const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
    };
    return (
      <Pressable key={route.key} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.slot}>
        <Icon color={focused ? colors.tabActive : colors.tab} size={22} strokeWidth={focused ? 2.5 : 2.1} />
        <View style={styles.labelBox}>
          <AppText size={11} weight="semibold" numberOfLines={2} color={focused ? colors.tabActive : colors.tab} style={styles.label}>
            {label}
          </AppText>
        </View>
      </Pressable>
    );
  };
  // The bar is solid so scrolled content never reads through it, and a strip of page
  // colour fills the gap between the bar and the screen edge.
  const barFill = scheme === 'dark' ? '#241E48' : '#FFFFFF';
  const barStyle = [styles.bar, { height: barHeight, backgroundColor: barFill, borderColor: colors.glassBorder }];
  const barTabs = (
    <>
      {tabs.slice(0, mid).map(renderTab)}
      <View pointerEvents="none" style={{ width: cluster }} />
      {tabs.slice(mid).map(renderTab)}
    </>
  );
  return (
    <>
    <View
      pointerEvents="none"
      style={[styles.underlay, { height: Math.max(insets.bottom, 10) + barHeight / 2, backgroundColor: colors.bg }]}
    />
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 10) }]}>
      {capture.isRecording && capture.quiet && !onHome ? (
        <AppText size={12} weight="semibold" color={colors.danger} numberOfLines={2} style={styles.error}>
          {t('record.quiet')}
        </AppText>
      ) : capture.isRecording && !onHome ? (
        <AppText size={12} weight="semibold" color={colors.tabActive} numberOfLines={1} style={styles.error}>
          {t(capture.locked ? 'record.tapToSend' : 'record.slideToLock')}
        </AppText>
      ) : capture.holdHint && !onHome ? (
        <AppText size={12} weight="semibold" color={colors.tabActive} numberOfLines={2} style={styles.error}>
          {t('record.holdHint')}
        </AppText>
      ) : capture.error && !onHome ? (
        <AppText
          size={12}
          color={colors.danger}
          numberOfLines={2}
          style={[styles.error, styles.errorPill, { backgroundColor: colors.glassStrong }]}
        >
          {capture.error}
        </AppText>
      ) : null}
      {Platform.OS === 'android' ? (
        <View style={barStyle}>{barTabs}</View>
      ) : (
        <BlurView intensity={scheme === 'dark' ? 42 : 30} tint={scheme === 'dark' ? 'dark' : 'light'} style={barStyle}>
          {barTabs}
        </BlurView>
      )}
      <View pointerEvents="box-none" style={[styles.captureColumn, { height: columnHeight }]}>
        <RecordOrb
          size={CAPTURE_SIZE}
          variant="logo"
          touchWidth={cluster}
          touchHeight={columnHeight}
          recording={capture.isRecording}
          processing={capture.busy && !capture.isRecording}
          accessibilityLabel={t('tabs.record')}
          locked={capture.locked}
          onHoldStart={() => void capture.startHold()}
          onHoldEnd={() => void capture.stopAndSubmit()}
          onLock={capture.lock}
          onTap={() => void capture.cancelTap()}
          onStop={() => void capture.stopAndSubmit()}
          onToggle={() => void capture.toggle()}
        />
        <View pointerEvents="none" style={[styles.caption, { width: cluster }]}>
          <AppText
            size={11}
            weight="semibold"
            numberOfLines={1}
            color={capture.isRecording ? colors.tabActive : colors.tab}
            style={styles.label}
          >
            {capture.isRecording ? formatDuration(capture.durationMillis) : stage ? t(`record.${stage}`) : t('record.holdLabel')}
          </AppText>
        </View>
      </View>
    </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16 },
  underlay: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bar: {
    borderRadius: 32,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingBottom: 8,
    overflow: 'visible',
  },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4, minWidth: 44, minHeight: 48, paddingHorizontal: 2 },
  labelBox: { height: 26, alignSelf: 'stretch', justifyContent: 'center' },
  label: { textAlign: 'center', lineHeight: 13 },
  captureColumn: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -CAPTURE_SIZE / 2,
    alignItems: 'center',
  },
  caption: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    alignItems: 'center',
  },
  error: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: -CAPTURE_SIZE / 2 - 28,
    textAlign: 'center',
  },
  errorPill: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, overflow: 'hidden' },
});
