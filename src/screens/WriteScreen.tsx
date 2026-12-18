import {
  AudioModule,
  AudioQuality,
  IOSOutputFormat,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StatusBar, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IOS_SPEECH_BIT_RATE, IOS_SPEECH_SAMPLE_RATE, speechRecordingCore } from '@/capture/speech-recording';
import { Aurora } from '@/components/Aurora';
import { AppText, PrimaryButton } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { recordingClock } from '@/lib/format';
import { sheetTopInset } from '@/lib/layout';
import { useTheme } from '@/theme/ThemeProvider';
import { cleanLongText, wordCount } from '../../shared/parse/long-text';
import { loadFreeLimits } from '@/lib/free-limits';
import {
  emptyDrafts,
  fallbackTitle,
  isLongTextMode,
  letterCount,
  lettersLeft,
  LONG_TEXT_EMOJI,
  LONG_TEXT_MODES,
  longTextOverLimit,
  type LongTextDrafts,
  type LongTextMode,
} from '@/lib/long-text-modes';
import { addLongTextUsed, loadDrafts, readLongTextUsed, saveDrafts } from '@/lib/long-text-usage';
import { PRO_MAX_SECONDS_PER_RECORDING } from '../../shared/parse/quota';

const SPEECH = {
  ...speechRecordingCore(),
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.HIGH,
    sampleRate: IOS_SPEECH_SAMPLE_RATE,
    bitRate: IOS_SPEECH_BIT_RATE,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
};

export function WriteScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; mode?: string }>();
  const modeParam = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const itemId = Array.isArray(params.id) ? params.id[0] : params.id;
  const app = useApp();
  const existing = itemId ? app.items.find((item) => item.id === itemId) : null;
  // Editing a saved note uses its own fields; a new text keeps one draft per kind, kept on the phone.
  const [editTitle, setEditTitle] = useState(existing?.title ?? '');
  const [editBody, setEditBody] = useState(existing?.notes ?? '');
  const [drafts, setDrafts] = useState<LongTextDrafts>(emptyDrafts);
  const draftsReady = useRef(false);
  const [recordingId, setRecordingId] = useState<string | null>(existing?.recordingId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorder = useAudioRecorder(SPEECH);
  const state = useAudioRecorderState(recorder, 250);
  const maxSeconds = app.usage.isPro ? PRO_MAX_SECONDS_PER_RECORDING : null;
  const [mode, setMode] = useState<LongTextMode>(isLongTextMode(modeParam) ? modeParam : 'story');
  const title = existing ? editTitle : drafts[mode].title;
  const body = existing ? editBody : drafts[mode].body;
  const setTitle = (value: string) => {
    if (existing) setEditTitle(value);
    else setDrafts((current) => ({ ...current, [mode]: { ...current[mode], title: value } }));
  };
  const setBody = (next: string | ((current: string) => string)) => {
    if (existing) {
      setEditBody(next);
      return;
    }
    setDrafts((current) => {
      const value = typeof next === 'function' ? next(current[mode].body) : next;
      return { ...current, [mode]: { ...current[mode], body: value } };
    });
  };
  const words = wordCount(`${title} ${body}`);
  const userId = app.user?.id ?? null;
  const [used, setUsed] = useState(0);
  const [limit, setLimit] = useState<number | null>(3000);
  // Editing only costs the letters it adds; a new text costs all of its letters.
  const baseLetters = existing ? letterCount(`${existing.title} ${existing.notes ?? ''}`) : 0;
  const letters = Math.max(0, letterCount(`${title} ${body}`) - baseLetters);
  const overLimit = longTextOverLimit(letters, used, limit, app.usage.isPro);
  // What is left after this text: it goes down while typing, and becomes final on save.
  const left = lettersLeft(used + letters, limit);
  const hasDraft = !existing && Boolean(title.trim() || body.trim());
  const clearDraft = () => {
    setDrafts((current) => ({ ...current, [mode]: { title: '', body: '' } }));
    setRecordingId(null);
  };
  const canSave = Boolean(title.trim() || body.trim());

  useEffect(() => {
    let active = true;
    void readLongTextUsed(userId).then((value) => active && setUsed(value));
    void loadFreeLimits().then((value) => active && setLimit(value.free_long_text_chars));
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    if (existing) return;
    let active = true;
    void loadDrafts().then((stored) => {
      if (!active) return;
      // Anything typed before the drafts loaded wins over the stored copy.
      setDrafts((current) =>
        Object.fromEntries(
          LONG_TEXT_MODES.map((key) => [key, current[key].title || current[key].body ? current[key] : stored[key]]),
        ) as LongTextDrafts,
      );
      draftsReady.current = true;
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (existing || !draftsReady.current) return;
    const timer = setTimeout(() => void saveDrafts(drafts), 600);
    return () => clearTimeout(timer);
  }, [drafts, existing]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 4500);
    return () => clearTimeout(timer);
  }, [error]);

  const stopAndAppend = async () => {
    const durationMs = state.durationMillis;
    setBusy(true);
    setError(null);
    try {
      await recorder.stop();
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => undefined);
      if (durationMs < 1000) {
        setError(t('record.tooShort'));
        return;
      }
      const result = await app.captureLongText({ audioUri: recorder.uri, durationMs });
      if (result === 'quota') {
        router.push('/paywall');
        return;
      }
      const cleaned = cleanLongText(result.text);
      setBody((current) => (current.trim() ? `${current.trim()}\n\n${cleaned.body}` : cleaned.body));
      if (!title.trim()) setTitle(cleaned.title);
      if (result.recordingId) setRecordingId(result.recordingId);
    } catch {
      setError(t('errors.transcription'));
    } finally {
      setBusy(false);
    }
  };

  const toggleRecord = async () => {
    if (state.isRecording) {
      await stopAndAppend();
      return;
    }
    if (overLimit) {
      router.push('/paywall');
      return;
    }
    setError(null);
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setError(t('record.permission'));
      return;
    }
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
    await setIsAudioActiveAsync(true).catch(() => undefined);
    await recorder.prepareToRecordAsync(SPEECH);
    recorder.record();
  };

  const save = async () => {
    if (!canSave) return;
    if (overLimit) {
      router.push('/paywall');
      return;
    }
    // One letter is enough: a missing title comes from the text, a missing text from the title.
    const finalTitle = title.trim() || fallbackTitle(body, t(`write.modes.${mode}`));
    const finalBody = body.trim() || title.trim();
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        await app.updateItem(existing.id, { title: finalTitle, notes: finalBody });
        await addLongTextUsed(userId, letters, used);
        router.back();
        return;
      }
      const result = await app.saveLongDocument({ title: finalTitle, body: finalBody, recordingId });
      if (result === 'quota') {
        router.push('/paywall');
        return;
      }
      await addLongTextUsed(userId, letters, used);
      const cleared = { ...drafts, [mode]: { title: '', body: '' } };
      setDrafts(cleared);
      await saveDrafts(cleared);
      setRecordingId(null);
      router.back();
    } catch {
      setError(t('errors.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Aurora>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          padding: 20,
          paddingTop: sheetTopInset(insets.top, Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0, Platform.OS) + 8,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 12,
        }}
      >
        <Pressable onPress={() => router.back()} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
          <AppText color={colors.muted}>{t('close')}</AppText>
        </Pressable>
        <AppText size={28} weight="extrabold">
          {t('write.title')}
        </AppText>
        {!existing ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
            {LONG_TEXT_MODES.map((key) => {
              const active = mode === key;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    if (!state.isRecording) setMode(key);
                  }}
                  style={({ pressed }) => ({
                    width: 104,
                    minHeight: 92,
                    borderRadius: 20,
                    padding: 12,
                    justifyContent: 'space-between',
                    backgroundColor: active ? colors.primary : colors.glass,
                    borderWidth: 1,
                    borderColor: active ? colors.primary : colors.glassBorder,
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  })}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <AppText size={26}>{LONG_TEXT_EMOJI[key]}</AppText>
                    {drafts[key].title.trim() || drafts[key].body.trim() ? (
                      <View
                        accessibilityLabel={t('write.hasDraft')}
                        style={{ width: 9, height: 9, borderRadius: 5, marginTop: 4, backgroundColor: active ? colors.onPrimary : colors.primary }}
                      />
                    ) : null}
                  </View>
                  <AppText size={13} weight="bold" color={active ? colors.onPrimary : colors.text} numberOfLines={2}>
                    {t(`write.modes.${key}`)}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        <AppText color={colors.muted}>{t(`write.hints.${mode}`)}</AppText>
        {hasDraft ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              borderRadius: 14,
              paddingVertical: 8,
              paddingHorizontal: 12,
              backgroundColor: colors.glass,
              borderWidth: 1,
              borderColor: colors.glassBorder,
            }}
          >
            <AppText size={13} weight="semibold" color={colors.muted} style={{ flex: 1 }}>
              {t('write.draftNote')}
            </AppText>
            <Pressable accessibilityRole="button" onPress={clearDraft} hitSlop={8}>
              <AppText size={13} weight="bold" color={colors.danger}>
                {t('write.clearDraft')}
              </AppText>
            </Pressable>
          </View>
        ) : null}
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder={t(`write.titles.${mode}`)}
          placeholderTextColor={colors.soft}
          style={{ color: colors.text, fontSize: 22, fontWeight: '700', minHeight: 44 }}
        />
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder={t(`write.bodies.${mode}`)}
          placeholderTextColor={colors.soft}
          multiline
          textAlignVertical="top"
          style={{
            color: colors.text,
            fontSize: 18,
            lineHeight: 28,
            minHeight: 280,
          }}
        />
        <AppText size={13} color={overLimit ? colors.danger : colors.muted}>
          {app.usage.isPro || limit == null
            ? t('write.words', { count: words })
            : t('write.wordsFree', { count: letters, left: left ?? 0, limit })}
        </AppText>
        {!app.usage.isPro && limit ? (
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.glass, overflow: 'hidden' }}>
            <View
              style={{
                height: 6,
                borderRadius: 3,
                width: `${Math.min(100, ((left ?? 0) / limit) * 100)}%`,
                backgroundColor: overLimit ? colors.danger : colors.primary,
              }}
            />
          </View>
        ) : null}
        {overLimit ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/paywall')}
            style={{ borderRadius: 18, padding: 14, gap: 4, backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.primary }}
          >
            <AppText weight="bold">{t('write.limitTitle')}</AppText>
            <AppText size={13} color={colors.muted}>
              {t('write.limitBody', { limit: limit ?? 0 })}
            </AppText>
            <AppText size={14} weight="bold" color={colors.primary}>
              {t('write.goPro')}
            </AppText>
          </Pressable>
        ) : null}
        {error ? <AppText color={colors.danger}>{error}</AppText> : null}
        <PrimaryButton
          tone="glass"
          label={state.isRecording ? recordingClock(state.durationMillis, maxSeconds) : t('write.append')}
          onPress={() => void toggleRecord()}
          loading={busy && !state.isRecording}
        />
        <PrimaryButton
          tone="glass"
          label={t('write.share')}
          onPress={() => void Share.share({ message: `${title}\n\n${body}`.trim() })}
          disabled={!body.trim()}
        />
        <PrimaryButton
          label={overLimit ? t('write.goPro') : t('write.save')}
          onPress={() => void save()}
          loading={busy}
          disabled={!canSave}
        />
      </ScrollView>
    </Aurora>
  );
}
