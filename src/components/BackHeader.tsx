import { ChevronLeft } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { router } from 'expo-router';

import { AppText } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { useTheme } from '@/theme/ThemeProvider';

/** The same small "‹ Close" link at the top of every pushed screen. */
export function BackHeader({ onPress }: { onPress?: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.replace('/home')))}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={t('close')}
      style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 2 }}
    >
      <ChevronLeft color={colors.muted} size={20} />
      <AppText color={colors.muted}>{t('close')}</AppText>
    </Pressable>
  );
}
