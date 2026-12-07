import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Aurora } from '@/components/Aurora';
import { BackHeader } from '@/components/BackHeader';
import { UndoToast, useUndoDelete } from '@/components/UndoToast';
import { tabBarClearance } from '@/components/GlassTabBar';
import { ItemCard } from '@/components/ItemCard';
import { AppText, EmptyState } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { useTheme } from '@/theme/ThemeProvider';

export function ArchiveScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { items, profile, updateItem, deleteItem } = useApp();
  const undo = useUndoDelete({ deleteItem });
  const archived = items.filter((item) => item.completedAt && !undo.hiddenItemIds.includes(item.id));
  return (
    <Aurora>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: Math.max(insets.top, 16) + 8, paddingBottom: tabBarClearance(insets.bottom), gap: 12 }}>
        <BackHeader />
        <AppText size={32} weight="extrabold">
          {t('archive.title')}
        </AppText>
        <AppText color={colors.muted}>{t('archive.hint')}</AppText>
        {archived.length === 0 ? <EmptyState title={t('archive.emptyTitle')} body={t('archive.emptyBody')} /> : null}
        {archived.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            timeZone={profile.timezone}
            // The ticked box puts the item back in the open list.
            onToggle={() => void updateItem(item.id, { completedAt: null })}
            onDelete={() => undo.removeItem(item.id)}
          />
        ))}
      </ScrollView>
      <UndoToast visible={undo.visible} bottom={24} onUndo={undo.undo} onDismiss={undo.dismiss} />
    </Aurora>
  );
}
