import { AlarmClock, CalendarDays, ListChecks, ShoppingCart, TriangleAlert } from 'lucide-react-native';
import type { ComponentType } from 'react';
import { Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { useTheme } from '@/theme/ThemeProvider';

export type TileKey = 'reminders' | 'calendar' | 'shopping' | 'overdue' | 'all';

type Props = {
  counts: Record<TileKey, number>;
  onOpen: (key: TileKey) => void;
};

/**
 * The item kinds as soft colored buttons. A tap opens that kind in a sheet, so Home
 * itself stays on today's list.
 */
export function CategoryTiles({ counts, onOpen }: Props) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const tiles: { key: TileKey; Icon: ComponentType<{ color: string; size: number }>; tile: string; icon: string }[] = [
    { key: 'reminders', Icon: AlarmClock, tile: colors.reminder.tile, icon: colors.reminder.icon },
    { key: 'calendar', Icon: CalendarDays, tile: colors.event.tile, icon: colors.event.icon },
    { key: 'shopping', Icon: ShoppingCart, tile: colors.shopping.tile, icon: colors.shopping.icon },
  ];
  const wide: { key: TileKey; Icon: ComponentType<{ color: string; size: number }>; tile: string; icon: string }[] = [
    { key: 'all', Icon: ListChecks, tile: colors.task.tile, icon: colors.task.icon },
    ...(counts.overdue > 0
      ? [{ key: 'overdue' as TileKey, Icon: TriangleAlert, tile: colors.reminder.tile, icon: colors.danger }]
      : []),
  ];
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {tiles.map(({ key, Icon, tile, icon }) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={`${t(`filters.${key}`)}: ${counts[key]}`}
            onPress={() => onOpen(key)}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: 96,
              borderRadius: 22,
              padding: 12,
              justifyContent: 'space-between',
              backgroundColor: tile,
              transform: [{ scale: pressed ? 0.96 : 1 }],
            })}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: colors.glassStrong, alignItems: 'center', justifyContent: 'center' }}>
                <Icon color={icon} size={19} />
              </View>
              <AppText size={20} weight="extrabold" color={icon}>
                {String(counts[key])}
              </AppText>
            </View>
            <AppText size={13} weight="bold" numberOfLines={1} color={colors.text}>
              {t(`filters.${key}`)}
            </AppText>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {wide.map(({ key, Icon, tile, icon }) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={`${t(`filters.${key}`)}: ${counts[key]}`}
            onPress={() => onOpen(key)}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: 52,
              borderRadius: 18,
              paddingHorizontal: 14,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              backgroundColor: tile,
              transform: [{ scale: pressed ? 0.97 : 1 }],
            })}
          >
            <Icon color={icon} size={18} />
            <AppText size={14} weight="bold" style={{ flex: 1 }} numberOfLines={1} color={colors.text}>
              {t(`filters.${key}`)}
            </AppText>
            <AppText size={15} weight="extrabold" color={icon}>
              {String(counts[key])}
            </AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
