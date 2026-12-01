import { Bell } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCapture } from '@/capture/CaptureProvider';
import { Aurora } from '@/components/Aurora';
import { Logo } from '@/components/Brand';
import { CaptureTools } from '@/components/CaptureTools';
import { EditSheet } from '@/components/EditSheet';
import { tabBarClearance } from '@/components/GlassTabBar';
import { ItemCard } from '@/components/ItemCard';
import { RecordOrb } from '@/components/RecordOrb';
import { AppText, PrimaryButton, Sheet } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import type { InboxItem } from '@/domain/types';
import { useI18n } from '@/i18n';
import { errorText } from '@/lib/errors';
import { greetingKey, isOverdue, recordingClock } from '@/lib/format';
import { recentInboxItems, todayTasks } from '@/lib/home-summary';
import { consumeAutoRecord, onAutoRecord } from '@/lib/record-signal';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme/ThemeProvider';
import { deviceTimeZone } from '../../shared/parse/time';

const RECENT_PREVIEW = 3;

export function HomeScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { profile, items, updateItem, deleteItem, toggleComplete } = useApp();
  const capture = useCapture();
  const { start } = capture;
  const params = useLocalSearchParams<{ item?: string | string[]; autostart?: string | string[] }>();
  const autostart = Array.isArray(params.autostart) ? params.autostart[0] : params.autostart;
  const linkedId = Array.isArray(params.item) ? params.item[0] : params.item;
  const [picked, setPicked] = useState<InboxItem | null>(null);
  const [bell, setBell] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const now = useNow();
  const linked = linkedId ? items.find((item) => item.id === linkedId) ?? null : null;
  const editing = picked ?? linked;
  const openItems = items.filter((item) => !item.completedAt);
  const today = todayTasks(openItems, now, profile.timezone);
  const recent = recentInboxItems(openItems, new Set(), RECENT_PREVIEW);
  const overdue = openItems.filter((item) => isOverdue(item, now, profile.timezone));
  const upcoming = openItems
    .filter((item) => item.dueAt && new Date(item.dueAt).getTime() > now.getTime() - 60 * 60 * 1000)
    .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))
    .slice(0, 5);
  const greeting = t(`greet.${greetingKey(now, deviceTimeZone())}`);

  useEffect(() => {
    const stop = onAutoRecord(() => {
      if (consumeAutoRecord()) void start();
    });
    return () => {
      stop();
    };
  }, [start]);

  useFocusEffect(
    useCallback(() => {
      const linkedStart = autostart === '1';
      const pending = consumeAutoRecord();
      if (!linkedStart && !pending) return;
      if (linkedStart) router.setParams({ autostart: '' });
      void start();
    }, [autostart, start]),
  );

  const openInbox = () => router.navigate('/inbox');
  const closeEditor = () => {
    setPicked(null);
    if (linkedId) router.setParams({ item: '' });
  };

  return (
    <Aurora>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 24,
          paddingTop: Math.max(insets.top, 16) + 8,
          paddingBottom: tabBarClearance(insets.bottom),
          gap: 22,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Logo />
          <Pressable
            onPress={() => setBell(true)}
            accessibilityRole="button"
            accessibilityLabel={t('comingUp')}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              backgroundColor: colors.glassStrong,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: colors.glassBorder,
            }}
          >
            <Bell color={colors.text} size={20} />
            {upcoming.length ? (
              <View
                style={{
                  position: 'absolute',
                  top: 10,
                  right: 10,
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: colors.dot,
                }}
              />
            ) : null}
          </Pressable>
        </View>

        <View style={{ gap: 8 }}>
          <AppText size={34} weight="extrabold">
            {profile.displayName ? t('greet.hello', { greeting, name: profile.displayName }) : greeting}
          </AppText>
          <AppText color={colors.muted}>{t('greet.subtitle')}</AppText>
        </View>

        <View style={{ alignItems: 'center' }}>
          <RecordOrb
            size={176}
            recording={capture.isRecording}
            accessibilityLabel={t('tabs.record')}
            label={
              capture.isRecording
                ? recordingClock(capture.durationMillis, capture.maxSeconds)
                : capture.busy
                  ? t('record.processing')
                  : undefined
            }
            onPress={() => void capture.toggle()}
            onHoldStart={() => void capture.start()}
            onHoldEnd={() => void capture.stopAndSubmit()}
          />
        </View>

        <View style={{ gap: 4 }}>
          <Pressable
            onPress={openInbox}
            accessibilityRole="button"
            style={{ minHeight: 48, justifyContent: 'center' }}
          >
            <AppText size={13} weight="semibold" color={colors.muted}>
              {today.length ? t('home.todayCount', { count: today.length }) : t('home.todayEmpty')}
              {overdue.length ? (
                <AppText size={13} weight="semibold" color={colors.danger}>
                  {` · ${t('home.overdueCount', { count: overdue.length })}`}
                </AppText>
              ) : null}
            </AppText>
          </Pressable>
        </View>

        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <AppText weight="bold" size={20}>
              {t('home.recentItems')}
            </AppText>
            <Pressable
              onPress={openInbox}
              accessibilityRole="button"
              accessibilityLabel={t('home.seeAll')}
              style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 }}
            >
              <AppText weight="semibold" color={colors.primary}>
                {t('home.seeAll')}
              </AppText>
            </Pressable>
          </View>
          {recent.length === 0 ? (
            <AppText color={colors.muted}>{t('home.emptyBody')}</AppText>
          ) : null}
          {recent.map((item) => (
            <HomeRow
              key={item.id}
              item={item}
              onOpen={() => setPicked(item)}
              onToggle={() => void toggleComplete(item.id)}
            />
          ))}
        </View>
        <CaptureTools />
      </ScrollView>

      <EditSheet
        visible={Boolean(editing)}
        item={editing}
        timeZone={profile.timezone}
        defaultOffsets={profile.reminderOffsets}
        onClose={closeEditor}
        onChange={(patch) => {
          if (!editing) return;
          const next = { ...editing, ...patch };
          setPicked(next);
          void updateItem(editing.id, patch);
        }}
        onDelete={() => {
          if (!editing) return;
          setConfirmId(editing.id);
        }}
      />
      <Sheet
        visible={Boolean(confirmId)}
        onClose={() => {
          setConfirmId(null);
          setConfirmError(null);
        }}
      >
        <AppText size={20} weight="extrabold">
          {t('history.pastDeleteTitle')}
        </AppText>
        <AppText color={colors.muted}>{t('history.pastDeleteBody')}</AppText>
        {confirmError ? <AppText color={colors.danger}>{confirmError}</AppText> : null}
        <PrimaryButton
          label={t('delete')}
          onPress={() => {
            if (!confirmId) return;
            setConfirmError(null);
            void deleteItem(confirmId)
              .then(() => {
                if (editing?.id === confirmId) closeEditor();
                setConfirmId(null);
              })
              .catch((caught) => setConfirmError(errorText(caught, t('errors.generic'))));
          }}
        />
        <PrimaryButton
          tone="glass"
          label={t('cancel')}
          onPress={() => {
            setConfirmId(null);
            setConfirmError(null);
          }}
        />
      </Sheet>
      <Sheet visible={bell} onClose={() => setBell(false)}>
        <AppText size={20} weight="extrabold">
          {t('comingUp')}
        </AppText>
        {upcoming.length === 0 ? <AppText color={colors.muted}>{t('noUpcoming')}</AppText> : null}
        {upcoming.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            timeZone={profile.timezone}
            onPress={() => {
              setBell(false);
              setPicked(item);
            }}
            onDelete={() => setConfirmId(item.id)}
          />
        ))}
      </Sheet>
    </Aurora>
  );
}

function HomeRow({
  item,
  onOpen,
  onToggle,
}: {
  item: InboxItem;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: false }}
        accessibilityLabel={item.title}
        style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            borderWidth: 1.5,
            borderColor: colors.soft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        />
      </Pressable>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={item.title}
        style={{ flex: 1, minHeight: 48, justifyContent: 'center' }}
      >
        <AppText weight="semibold" numberOfLines={1}>
          {item.title}
        </AppText>
      </Pressable>
    </View>
  );
}
