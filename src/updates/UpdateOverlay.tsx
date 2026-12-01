import { ActivityIndicator, Appearance, Image, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { splashBackground } from '@/lib/splash-frame';
import mark from '../../assets/brand/logo-1024.png';

export function UpdateOverlay({ phase, progress }: { phase: 'download' | 'restart'; progress?: number }) {
  const { t } = useI18n();
  const background = splashBackground(Appearance.getColorScheme());
  const light = background === '#E7F6F1';
  const ink = light ? '#16352C' : '#F4FBF8';
  const muted = light ? '#3D6B5E' : '#B7D4CB';
  const percent =
    phase === 'download' && typeof progress === 'number' ? `${Math.min(100, Math.max(0, Math.round(progress * 100)))}%` : null;
  const detail = phase === 'restart' ? t('updates.applyingRestart') : t('updates.applyingDownload');
  return (
    <View accessibilityViewIsModal style={[styles.fill, { backgroundColor: background }]}>
      <Image source={mark} resizeMode="contain" style={styles.logo} accessibilityIgnoresInvertColors />
      <ActivityIndicator color={ink} size="large" />
      <AppText size={22} weight="extrabold" color={ink} style={styles.title}>
        {t('updates.applying')}
      </AppText>
      <AppText color={muted} style={styles.detail}>
        {percent ? `${detail} ${percent}` : detail}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 80,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 16,
  },
  logo: { width: 120, height: 120, marginBottom: 8 },
  title: { textAlign: 'center' },
  detail: { textAlign: 'center' },
});
