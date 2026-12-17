import { Archive, Bell, ChevronRight, Share2, Trash2, Users } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { warmInterstitial } from '@/ads/interstitial';
import { HomeBanner, RewardedRecordingOffer } from '@/components/Ads';
import { CategoryTiles, type TileKey } from '@/components/CategoryTiles';
import { Aurora } from '@/components/Aurora';
import { CaptureTools, ExampleLinks } from '@/components/CaptureTools';
import { tabBarClearance } from '@/components/GlassTabBar';
import { ItemCard } from '@/components/ItemCard';
import { useCapture } from '@/capture/CaptureProvider';
import { RecordingCard } from '@/components/RecordingCard';
import { SearchBar } from '@/components/SearchBar';
import { EditSheet, type EditableItem } from '@/components/EditSheet';
import { UndoToast, useUndoDelete } from '@/components/UndoToast';
import { AppText, Chip, EmptyState, PrimaryButton, Sheet } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import type { InboxItem } from '@/domain/types';
import { errorText } from '@/lib/errors';
import { greetingKey, isOverdue, recordingClock } from '@/lib/format';
import { consumeAutoRecord, onAutoRecord } from '@/lib/record-signal';
import { searchItems, searchRecordings } from '@/lib/search';
import { useNow } from '@/lib/useNow';
import { useRecordingPlayback } from '@/playback/useRecordingPlayback';
import { useI18n } from '@/i18n';
import { formatInviteCode, inviteLink, loadSharedLists, type SharedList } from '@/services/shared-lists';
import { useTheme } from '@/theme/ThemeProvider';
import { todayTasks } from '@/lib/home-summary';
import { usageHeadline } from '@/lib/usage-label';
import { deviceTimeZone, isSameZonedDay } from '../../shared/parse/time';
import { localWeekKey, summarizeWeek } from '@/lib/week-summary';
import { streakCount, streakMilestone } from '@/lib/streak';
import { CATEGORIES, type Category } from '../../shared/parse/category';

type Filter = 'today' | 'overdue' | 'reminders' | 'calendar' | 'shopping' | 'all';

export function InboxScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { profile, usage, plan, items, recordings, user, updateItem, deleteItem, deleteItems, deleteRecording, deleteAllRecordings, toggleComplete } = useApp();
  const undo = useUndoDelete({ deleteItem, deleteRecording });
  const [familyList, setFamilyList] = useState<SharedList | null>(null);
  const capture = useCapture();
  const { start } = capture;
  const playback = useRecordingPlayback();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ item?: string | string[]; autostart?: string | string[] }>();
  const autostart = Array.isArray(params.autostart) ? params.autostart[0] : params.autostart;
  const linkedId = Array.isArray(params.item) ? params.item[0] : params.item;
  const [filter, setFilter] = useState<Filter>('today');
  const [category] = useState<Category | 'all'>('all');
  // A kind opened from the colored buttons, shown in a sheet over Home.
  const [panel, setPanel] = useState<TileKey | null>(null);
  const [panelCategory, setPanelCategory] = useState<Category | 'all'>('all');
  useEffect(() => {
    void warmInterstitial(plan);
  }, [plan]);
  const [weekOpen, setWeekOpen] = useState(false);
  const [tip, setTip] = useState(false);
  const [query, setQuery] = useState('');
  // A finger slid up on the record button to lock the take must not scroll the page.
  const searching = query.trim().length > 0;
  const shownItems = items.filter((item) => !undo.hiddenItemIds.includes(item.id));
  const shownRecordings = recordings.filter((recording) => !undo.hiddenRecordingIds.includes(recording.id));
  const foundItems = searching ? searchItems(shownItems, query) : [];
  const foundRecordings = searching ? searchRecordings(shownRecordings, query) : [];
  const [picked, setPicked] = useState<InboxItem | null>(null);
  const linked = linkedId ? items.find((item) => item.id === linkedId) ?? null : null;
  const editing = picked ?? linked;
  const [bell, setBell] = useState(false);
  const [confirm, setConfirm] = useState<
    | { kind: 'recording'; id: string }
    | { kind: 'recordings' }
    | { kind: 'item'; id: string }
    | { kind: 'overdue' }
    | null
  >(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const now = useNow();
  const overdue = shownItems
    .filter((item) => isOverdue(item, now, profile.timezone))
    .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''));
  const visible = filterItems(shownItems, filter, now, profile.timezone, category);
  const shown =
    filter === 'overdue'
      ? overdue
      : filter === 'today'
        ? visible.filter((item) => !isOverdue(item, now, profile.timezone))
        : filter === 'all'
          ? visible.filter((item) => !isOverdue(item, now, profile.timezone))
          : [...visible].sort(
              (a, b) => Number(isOverdue(b, now, profile.timezone)) - Number(isOverdue(a, now, profile.timezone)),
            );
  const showOverdueSection = (filter === 'today' || filter === 'all') && overdue.length > 0;
  const upcoming = shownItems
    .filter((item) => item.dueAt && !item.completedAt && new Date(item.dueAt).getTime() > now.getTime() - 60 * 60 * 1000)
    .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))
    .slice(0, 5);
  const activeTasks = shownItems.filter((item) => item.type === 'task' && !item.completedAt).length;
  const notesToday = shownItems.filter(
    (item) => item.type === 'note' && isSameZonedDay(new Date(item.createdAt), now, profile.timezone),
  ).length;
  const greeting = t(`greet.${greetingKey(now, deviceTimeZone())}`);
  const todayCount = todayTasks(shownItems, now, profile.timezone).length;
  const tileCounts: Record<TileKey, number> = {
    reminders: filterItems(shownItems, 'reminders', now, profile.timezone, 'all').length,
    calendar: filterItems(shownItems, 'calendar', now, profile.timezone, 'all').length,
    shopping: filterItems(shownItems, 'shopping', now, profile.timezone, 'all').length,
    overdue: overdue.length,
    all: filterItems(shownItems, 'all', now, profile.timezone, 'all').length,
  };
  const panelItems = panel ? filterItems(shownItems, panel, now, profile.timezone, panelCategory) : [];
  const usageLine = usageHeadline({ plan, count: usage.count, limit: usage.limit });
  const listEmpty = shown.length === 0 && !showOverdueSection && (filter === 'today' || filter === 'all');
  const showExamples = recordings.every((recording) => recording.status === 'failed') || listEmpty;
  const streak = streakCount(shownItems.map((item) => item.completedAt), now, profile.timezone);
  const milestone = streakMilestone(streak);
  const week = summarizeWeek(items, recordings, now, profile.timezone);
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
      const linked = autostart === '1';
      const pending = consumeAutoRecord();
      if (!linked && !pending) return;
      if (linked) router.setParams({ autostart: '' });
      void start();
    }, [autostart, start]),
  );
  useEffect(() => {
    const key = `talktray.week.${localWeekKey(now, profile.timezone)}`;
    void AsyncStorage.getItem(key).then((value) => setWeekOpen(value !== '1' && (week.done > 0 || week.recordings > 0)));
    void AsyncStorage.getItem('talktray.tip.round3').then((value) => setTip(value !== '1'));
  }, [now, profile.timezone, week.done, week.recordings]);
  useFocusEffect(() => {
    let alive = true;
    void loadSharedLists(profile.locale)
      .then((lists) => {
        if (!alive) return;
        const owned = lists.find((list) => list.ownerId === user?.id) ?? lists[0] ?? null;
        setFamilyList(owned);
      })
      .catch(() => {
        if (alive) setFamilyList(null);
      });
    return () => {
      alive = false;
    };
  });
  const shareFamily = () => {
    if (!familyList) {
      router.push('/lists');
      return;
    }
    const code = formatInviteCode(familyList.inviteCode);
    void Share.share({
      message: t('shared.inviteMessage', { name: familyList.name, code, link: inviteLink(familyList.inviteCode) }),
    });
  };
  return (
    <Aurora>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: Math.max(insets.top, 16) + 4, paddingBottom: tabBarClearance(insets.bottom) + 120, gap: 18 }}>
        {/* The banner sits at the very top, out of the way of the record button and the list. */}
        <HomeBanner />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <AppText size={28} weight="extrabold" numberOfLines={2}>
              {profile.displayName ? t('greet.hello', { greeting, name: profile.displayName }) : greeting}
            </AppText>
            {/* A zero streak reads as a scolding. Show it once there is one. */}
            {streak > 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('stats.streak', { count: streak })} onPress={() => router.push('/stats')} style={{ minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' }}>
                <AppText size={13} weight="semibold" color={colors.muted}>
                  {t('stats.streak', { count: streak })}
                  {milestone ? ` · ${t('stats.milestone', { count: milestone })}` : ''}
                </AppText>
              </Pressable>
            ) : null}
          </View>
          <UsageChip line={usageLine} />
          <Pressable
            onPress={() => setBell(true)}
            accessibilityRole="button"
            accessibilityLabel={t('comingUp')}
            style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}
          >
            <Bell color={colors.text} size={20} />
            {upcoming.length ? (
              <View style={{ position: 'absolute', top: 8, right: 8, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.dot }} />
            ) : null}
          </Pressable>
        </View>
        <RewardedRecordingOffer />
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Pressable onPress={() => setFilter('today')} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}>
            <AppText size={14} weight="semibold" color={colors.muted}>
              {todayCount ? t('home.todayCount', { count: todayCount }) : t('home.todayEmpty')}
              {overdue.length ? (
                <AppText size={14} weight="semibold" color={colors.danger}>
                  {` · ${t('home.overdueCount', { count: overdue.length })}`}
                </AppText>
              ) : null}
            </AppText>
          </Pressable>
        </View>
        <CaptureTools />
        {showExamples && !listEmpty ? <ExampleLinks /> : null}
        <SearchBar value={query} onChangeText={setQuery} />
        {searching ? (
          <View style={{ gap: 10 }}>
            <AppText weight="bold" size={18}>
              {foundItems.length + foundRecordings.length === 1
                ? t('search.resultsOne')
                : t('search.results', { count: foundItems.length + foundRecordings.length })}
            </AppText>
            {foundItems.length + foundRecordings.length === 0 ? (
              <EmptyState title={t('search.emptyTitle')} body={t('search.emptyBody')} />
            ) : null}
            {foundItems.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                timeZone={profile.timezone}
                onPress={() => setPicked(item)}
                onToggle={() => void toggleComplete(item.id)}
                onDelete={() => undo.removeItem(item.id)}
              />
            ))}
            {foundRecordings.map((recording) => (
              <RecordingCard
                key={recording.id}
                recording={recording}
                timeZone={profile.timezone}
                playback={playback}
                isPro={usage.isPro}
                lines={3}
                onDelete={() => setConfirm({ kind: 'recording', id: recording.id })}
              />
            ))}
          </View>
        ) : (
          <>
          <CategoryTiles counts={tileCounts} onOpen={(key) => { setPanelCategory('all'); setPanel(key); }} />
          <AppText weight="bold" size={18}>
            {t('today')}
          </AppText>
          {showOverdueSection ? (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <AppText weight="bold" size={18} color={colors.danger}>
                  {t('overdue.section')}
                </AppText>
                <Pressable onPress={() => setConfirm({ kind: 'overdue' })} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 }}>
                  <AppText size={13} weight="semibold" color={colors.danger}>
                    {t('history.pastClear')}
                  </AppText>
                </Pressable>
              </View>
              {overdue.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  timeZone={profile.timezone}
                  onPress={() => setPicked(item)}
                  onLongPress={() => setConfirm({ kind: 'item', id: item.id })}
                  onToggle={() => void toggleComplete(item.id)}
                  onDelete={() => undo.removeItem(item.id)}
                />
              ))}
            </View>
          ) : null}
          {shown.length === 0 && !showOverdueSection ? (
            <View style={{ gap: 8 }}>
              <EmptyState
                title={t(filter === 'overdue' ? 'overdue.emptyTitle' : 'home.emptyTitle')}
                body={t(filter === 'overdue' ? 'overdue.emptyBody' : 'home.emptyBody')}
              >
                {filter === 'today' || filter === 'all' ? (
                  <AppText color={colors.muted} style={{ textAlign: 'center' }}>
                    {t('home.example')}
                  </AppText>
                ) : null}
                {listEmpty ? <ExampleLinks /> : null}
              </EmptyState>
            </View>
          ) : (
            shown.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                timeZone={profile.timezone}
                onPress={() => setPicked(item)}
                onToggle={() => void toggleComplete(item.id)}
                onDelete={() => undo.removeItem(item.id)}
              />
            ))
          )}
          {/* Lists, groups and archive sit below the day's items, so the list is the first thing under the record button. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Pressable
              onPress={() => router.push('/lists')}
              accessibilityRole="button"
              accessibilityLabel={familyList?.name || t('home.familyTitle')}
              style={{ flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <Users color={colors.primary} size={18} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText weight="semibold" numberOfLines={1}>
                  {familyList?.name || t('home.familyTitle')}
                </AppText>
                <AppText size={12} color={colors.muted} numberOfLines={1}>
                  {t('home.familyBody')}
                </AppText>
              </View>
              {familyList ? (
                <AppText size={13} weight="bold" color={colors.primary}>
                  {formatInviteCode(familyList.inviteCode).slice(0, 4)}
                </AppText>
              ) : null}
              <ChevronRight color={colors.soft} size={16} />
            </Pressable>
            <Pressable
              onPress={shareFamily}
              accessibilityRole="button"
              accessibilityLabel={t('home.familyShare')}
              style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
            >
              <Share2 color={colors.primary} size={18} />
            </Pressable>
          </View>
          {tip ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <AppText size={13} color={colors.muted} style={{ flex: 1 }}>
                {t('tips.round3')}
              </AppText>
              <Pressable
                onPress={() => {
                  void AsyncStorage.setItem('talktray.tip.round3', '1');
                  setTip(false);
                }}
                accessibilityRole="button"
                style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 }}
              >
                <AppText size={13} weight="semibold" color={colors.primary}>
                  {t('tips.dismiss')}
                </AppText>
              </Pressable>
            </View>
          ) : null}
          <Pressable
            onPress={() => router.push('/archive')}
            accessibilityRole="button"
            style={{
              minHeight: 48,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: colors.glassBorder,
            }}
          >
            <Archive color={colors.text} size={16} />
            <AppText weight="semibold">{t('archive.open')}</AppText>
          </Pressable>
          <View style={{ gap: 4 }}>
            {weekOpen ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  onPress={() => router.push('/stats')}
                  accessibilityRole="button"
                  style={{ flex: 1, minHeight: 36, justifyContent: 'center' }}
                >
                  <AppText size={13} color={colors.muted} numberOfLines={1}>
                    {t('stats.weekTitle')} · {t('stats.done', { count: week.done })} · {t('stats.recordings', { count: week.recordings })}
                  </AppText>
                </Pressable>
                <Pressable
                  onPress={() => {
                    void AsyncStorage.setItem(`talktray.week.${localWeekKey(now, profile.timezone)}`, '1');
                    setWeekOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('stats.dismiss')}
                  style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 }}
                >
                  <AppText size={13} weight="semibold" color={colors.muted}>
                    {t('stats.dismiss')}
                  </AppText>
                </Pressable>
              </View>
            ) : null}
            <Pressable onPress={() => router.push('/stats')} accessibilityRole="button" style={{ flexDirection: 'row', minHeight: 48 }}>
              <Stat value={String(recordings.length)} label={t('home.voiceNotes')} tint={colors.task.icon} />
              <Stat value={String(activeTasks)} label={t('home.activeTasks')} tint={colors.shopping.icon} />
              <Stat value={String(notesToday)} label={t('home.notesToday')} tint={colors.note.icon} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <AppText weight="bold" size={18}>
              {t('home.recent')}
            </AppText>
            {recordings.length ? (
              // Quiet icon instead of red text, so deleting every recording is not one stray tap away.
              // It still opens the confirmation sheet.
              <Pressable
                onPress={() => setConfirm({ kind: 'recordings' })}
                accessibilityRole="button"
                accessibilityLabel={t('history.clear')}
                style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <Trash2 color={colors.soft} size={18} />
              </Pressable>
            ) : null}
          </View>
          <AppText size={12} color={colors.muted}>
            {t('history.hold')}
          </AppText>
          {shownRecordings.map((recording) => (
            <RecordingCard
              key={recording.id}
              recording={recording}
              timeZone={profile.timezone}
              playback={playback}
              isPro={usage.isPro}
              onLongPress={() => undo.removeRecording(recording.id, items.filter((item) => item.recordingId === recording.id).map((item) => item.id))}
              onDelete={() => undo.removeRecording(recording.id, items.filter((item) => item.recordingId === recording.id).map((item) => item.id))}
            />
          ))}
          </>
        )}
      </ScrollView>
      <EditSheet
        visible={Boolean(editing)}
        item={editing}
        timeZone={profile.timezone}
        defaultOffsets={profile.reminderOffsets}
        onClose={() => {
          setPicked(null);
          if (linkedId) router.setParams({ item: '' });
        }}
        onChange={(patch) => {
          if (!editing) return;
          const next = { ...editing, ...patch };
          setPicked(next);
          void updateItem(editing.id, patch);
        }}
        onDelete={() => {
          if (!editing) return;
          setConfirm({ kind: 'item', id: editing.id });
        }}
      />
      <Sheet
        visible={Boolean(confirm)}
        onClose={() => {
          setConfirm(null);
          setConfirmError(null);
        }}
      >
        <AppText size={20} weight="extrabold">
          {t(
            confirm?.kind === 'recordings'
              ? 'history.clearTitle'
              : confirm?.kind === 'overdue'
                ? 'history.pastClearTitle'
                : confirm?.kind === 'item'
                  ? 'history.pastDeleteTitle'
                  : 'history.deleteTitle',
          )}
        </AppText>
        <AppText color={colors.muted}>
          {t(
            confirm?.kind === 'recordings'
              ? 'history.clearBody'
              : confirm?.kind === 'overdue'
                ? 'history.pastClearBody'
                : confirm?.kind === 'item'
                  ? 'history.pastDeleteBody'
                  : 'history.deleteBody',
          )}
        </AppText>
        {confirmError ? <AppText color={colors.danger}>{confirmError}</AppText> : null}
        <PrimaryButton
          label={t('delete')}
          onPress={() => {
            const current = confirm;
            if (!current) return;
            setConfirmError(null);
            const run =
              current.kind === 'recording'
                ? deleteRecording(current.id)
                : current.kind === 'recordings'
                  ? deleteAllRecordings()
                  : current.kind === 'item'
                    ? deleteItem(current.id)
                    : deleteItems(overdue.map((item) => item.id));
            void run
              .then(() => {
                if (current.kind === 'item' && editing?.id === current.id) {
                  setPicked(null);
                  if (linkedId) router.setParams({ item: '' });
                }
                setConfirm(null);
              })
              .catch((caught) => setConfirmError(errorText(caught, t('errors.generic'))));
          }}
        />
        <PrimaryButton
          tone="glass"
          label={t('cancel')}
          onPress={() => {
            setConfirm(null);
            setConfirmError(null);
          }}
        />
      </Sheet>
      <Sheet visible={panel !== null} onClose={() => setPanel(null)}>
        {panel ? (
          <View style={{ gap: 12 }}>
            <AppText size={22} weight="extrabold">
              {t(`filters.${panel}`)}
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Chip compact label={t('categories.all')} active={panelCategory === 'all'} onPress={() => setPanelCategory('all')} />
              {CATEGORIES.map((key) => (
                <Chip key={key} compact label={t(`categories.${key}`)} active={panelCategory === key} onPress={() => setPanelCategory(key)} />
              ))}
            </View>
            {panelItems.length === 0 ? (
              <EmptyState
                title={t(panel === 'overdue' ? 'overdue.emptyTitle' : 'home.emptyTitle')}
                body={t(panel === 'overdue' ? 'overdue.emptyBody' : 'home.emptyBody')}
              />
            ) : (
              panelItems.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  timeZone={profile.timezone}
                  onPress={() => {
                    setPanel(null);
                    setPicked(item);
                  }}
                  onToggle={() => void toggleComplete(item.id)}
                  onDelete={() => undo.removeItem(item.id)}
                />
              ))
            )}
          </View>
        ) : null}
      </Sheet>
      <Sheet visible={bell} onClose={() => setBell(false)}>
        <AppText size={20} weight="extrabold">
          {t('comingUp')}
        </AppText>
        {upcoming.length === 0 ? <AppText color={colors.muted}>{t('noUpcoming')}</AppText> : null}
        {upcoming.map((item) => (
          <ItemCard key={item.id} item={item} timeZone={profile.timezone} onDelete={() => setConfirm({ kind: 'item', id: item.id })} />
        ))}
      </Sheet>
      <UndoToast visible={undo.visible} bottom={tabBarClearance(insets.bottom) + 64} onUndo={undo.undo} onDismiss={undo.dismiss} />
    </Aurora>
  );
}

function Stat({ value, label, tint }: { value: string; label: string; tint: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2, paddingVertical: 4 }}>
      <AppText size={20} weight="extrabold" color={tint}>
        {value}
      </AppText>
      <AppText size={12} color={colors.muted} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

function UsageChip({ line }: { line: ReturnType<typeof usageHeadline> }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  if (line.kind === 'pending') {
    return <View style={{ width: 64, height: 28, borderRadius: 99, backgroundColor: colors.field }} />;
  }
  const text =
    line.kind === 'pro'
      ? t('home.usagePro', { count: line.count, limit: line.limit })
      : line.kind === 'open'
        ? String(line.count)
        : t('home.usageLeft', { left: Math.max(0, line.limit - line.count) });
  return (
    <View
      style={{
        minHeight: 32,
        paddingHorizontal: 10,
        borderRadius: 99,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.field,
      }}
    >
      <AppText size={12} weight="semibold" color={line.kind === 'pro' ? colors.primary : colors.text}>
        {text}
      </AppText>
    </View>
  );
}

function filterItems(items: InboxItem[], filter: Filter, now: Date, timeZone: string, category: Category | 'all') {
  return items.filter((item) => {
    if (item.completedAt) return false;
    if (category !== 'all' && (item.category ?? 'other') !== category && !(category === 'shopping' && item.type === 'shopping')) return false;
    if (filter === 'overdue') return isOverdue(item, now, timeZone);
    if (filter === 'all') return true;
    if (filter === 'reminders') return item.type === 'reminder';
    if (filter === 'calendar') return item.type === 'event';
    if (filter === 'shopping') return item.type === 'shopping';
    const dueToday = item.dueAt ? isSameZonedDay(new Date(item.dueAt), now, timeZone) : false;
    const createdToday = isSameZonedDay(new Date(item.createdAt), now, timeZone);
    return dueToday || createdToday;
  });
}

export type { EditableItem };
