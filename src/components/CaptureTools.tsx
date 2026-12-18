import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { ERROR_VISIBLE_MS, useCapture } from '@/capture/CaptureProvider';
import { useProcessingStage } from '@/capture/useProcessingStage';
import { ProcessingCard } from '@/components/ProcessingCard';
import { AppText, Field, PrimaryButton } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { errorText } from '@/lib/errors';
import { useTheme } from '@/theme/ThemeProvider';
import { shouldPresentPaywall } from '../../shared/parse/quota';

/** Typing, long text, and the sample lines. The quota lives in the home header. */
export function CaptureTools() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { usage, recordings, processThought } = useApp();
  const capture = useCapture();
  const [typed, setTyped] = useState('');
  const [showType, setShowType] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), ERROR_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [error]);
  const sortingVoice = capture.busy && !capture.isRecording;
  const stage = useProcessingStage(sortingVoice || busy, sortingVoice ? 'voice' : 'text');
  const seen = recordings.filter((recording) => recording.status !== 'failed').length;

  const afterThought = useCallback(
    (result: 'review' | 'quota' | 'commands') => {
      if (result === 'commands') return;
      if (result === 'quota') {
        if (shouldPresentPaywall(seen, usage.isPro)) router.push('/paywall');
        else setError(t(usage.isPro ? 'errors.quotaPro' : 'errors.quota'));
        return;
      }
      router.push('/review');
    },
    [seen, t, usage.isPro],
  );

  const finish = useCallback(
    async (input: { durationMs: number; transcript?: string }) => {
      setBusy(true);
      setError(null);
      try {
        afterThought(await processThought(input));
      } catch (caught) {
        setError(errorText(caught, t('errors.generic')));
      } finally {
        setBusy(false);
      }
    },
    [afterThought, processThought, t],
  );

  return (
    <View style={{ gap: 4, alignItems: 'center' }}>
      {stage ? (
        <View style={{ alignSelf: 'stretch' }}>
          <ProcessingCard title={t(`record.${stage}`)} body={t('record.pendingBody')} />
        </View>
      ) : capture.isRecording ? (
        <AppText
          color={capture.quiet ? colors.danger : colors.muted}
          weight={capture.quiet ? 'semibold' : undefined}
          style={{ textAlign: 'center' }}
        >
          {capture.quiet ? t('record.quiet') : t(capture.locked ? 'record.tapToSend' : 'record.slideToLock')}
        </AppText>
      ) : capture.holdHint ? (
        <AppText weight="semibold" style={{ textAlign: 'center' }}>
          {t('record.holdHint')}
        </AppText>
      ) : null}
      {error || capture.error ? <AppText color={colors.danger}>{error || capture.error}</AppText> : null}
      {capture.pending ? (
        <PrimaryButton label={t('record.retryKept')} onPress={() => void capture.retryPending()} loading={capture.busy} />
      ) : null}
      <QuietLink label={t('record.typeInstead')} onPress={() => setShowType((value) => !value)} />
      <LongTextCard />
      {showType ? (
        <View style={{ gap: 10, alignSelf: 'stretch' }}>
          <Field
            value={typed}
            onChangeText={setTyped}
            placeholder={t('record.placeholder')}
            multiline
            autoCapitalize="sentences"
          />
          <PrimaryButton
            label={t('record.parse')}
            onPress={() => void finish({ durationMs: 0, transcript: typed || undefined })}
            disabled={!typed.trim()}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Sample prompts. Home shows these on a first visit and in the empty inbox, not on every return. */
export function ExampleLinks() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { usage, recordings, openSample } = useApp();
  const seen = recordings.filter((recording) => recording.status !== 'failed').length;
  const open = (locale: 'tr' | 'en') => {
    void openSample(locale).then((result) => {
      if (result === 'commands') return;
      if (result === 'quota') {
        if (shouldPresentPaywall(seen, usage.isPro)) router.push('/paywall');
        return;
      }
      router.push('/review');
    });
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
      <QuietLink label={t('record.sampleTr')} onPress={() => open('tr')} />
      <AppText color={colors.soft}>·</AppText>
      <QuietLink label={t('record.sampleEn')} onPress={() => open('en')} />
    </View>
  );
}

function QuietLink({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 10 }}>
      <AppText size={14} weight="semibold" color={colors.primary}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** A friendlier way into long text: write a story, a book chapter, a diary page. */
function LongTextCard() {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/write')}
      style={({ pressed }) => ({
        alignSelf: 'stretch',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 22,
        paddingVertical: 14,
        paddingHorizontal: 16,
        backgroundColor: colors.task.tile,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      <AppText size={28}>📖</AppText>
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText weight="bold">{t('write.cardTitle')}</AppText>
        <AppText size={12} color={colors.muted} numberOfLines={1}>
          {t('write.cardBody')}
        </AppText>
      </View>
      <AppText size={20} weight="bold" color={colors.task.icon}>
        ›
      </AppText>
    </Pressable>
  );
}
