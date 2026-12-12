import { BlurTargetView } from 'expo-blur';
import { type ReactNode, useRef } from 'react';
import { StyleSheet, View, type View as RNView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme/ThemeProvider';

export function Aurora({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const target = useRef<RNView>(null);
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <BlurTargetView ref={target} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={[styles.blob, styles.one, { backgroundColor: colors.blobs[0] }]} />
        <View style={[styles.blob, styles.two, { backgroundColor: colors.blobs[1] }]} />
        <View style={[styles.blob, styles.three, { backgroundColor: colors.blobs[2] }]} />
        <View style={[styles.blob, styles.four, { backgroundColor: colors.blobs[3] }]} />
        <View style={[styles.blob, styles.five, { backgroundColor: colors.blobs[4] }]} />
      </BlurTargetView>
      {/* On iPad and wide windows, content keeps a readable column instead of stretching edge to edge. */}
      <View style={styles.column}>{children}</View>
      {/* Scrolled content slides under this instead of under the clock and battery. */}
      <View pointerEvents="none" style={[styles.statusStrip, { height: insets.top, backgroundColor: colors.bg }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  column: { flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center' },
  blob: { position: 'absolute', borderRadius: 999 },
  statusStrip: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0.96 },
  // Kept faint so the page reads calm; cards and text carry the colour.
  one: { width: 280, height: 280, top: -60, left: -80, opacity: 0.45 },
  two: { width: 240, height: 240, top: 40, right: -70, opacity: 0.4 },
  three: { width: 220, height: 220, top: 280, left: -40, opacity: 0.3 },
  four: { width: 260, height: 260, bottom: 40, right: -50, opacity: 0.35 },
  five: { width: 180, height: 180, bottom: 180, left: 80, opacity: 0.25 },
});
