import { useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CaptureProvider, useCapture } from '@/capture/CaptureProvider';
import { useProcessingStage } from '@/capture/useProcessingStage';
import { Aurora } from '@/components/Aurora';
import { Logo } from '@/components/Brand';
import { TypeIcon } from '@/components/ItemCard';
import { ProcessingCard } from '@/components/ProcessingCard';
import { RecordOrb } from '@/components/RecordOrb';
import { AppText, GlassCard, PrimaryButton } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { formatDueLabel, formatDuration } from '@/lib/format';
import { PRIVACY_URL } from '@/lib/legal';
import { useTheme } from '@/theme/ThemeProvider';

const TRY_SECONDS = 60;

/** The first screen: say something and see it sorted, before any account is asked for. */
export function OnboardingScreen() {
  const [limited, setLimited] = useState(false);
  return (
    <CaptureProvider capSeconds={TRY_SECONDS} onResult={(result) => setLimited(result === 'quota')}>
      <TryIt limited={limited} />
    </CaptureProvider>
  );
}

function TryIt({ limited }: { limited: boolean }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { finishOnboarding, draft, discardDraft, profile } = useApp();
  const capture = useCapture();
  const insets = useSafeAreaInsets();
  const sorting = capture.busy && !capture.isRecording;
  const stage = useProcessingStage(sorting, 'voice');
  const result = draft && !capture.isRecording && !sorting ? draft : null;

  const toSignIn = async (mode: 'in' | 'up') => {
    await finishOnboarding();
    router.replace({ pathname: '/sign-in', params: { mode } });
  };

  return (
    <Aurora>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          padding: 24,
          paddingTop: Math.max(insets.top, 16) + 8,
          paddingBottom: Math.max(insets.bottom, 16) + 8,
          justifyContent: 'space-between',
          gap: 24,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <View style={{ flexShrink: 1 }}>
            <Logo />
          </View>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            style={{ flexShrink: 1, maxWidth: '55%', minHeight: 44, justifyContent: 'center' }}
            onPress={() => void toSignIn('in')}
          >
            <AppText weight="semibold" color={colors.primary} style={{ textAlign: 'right' }}>
              {t('onboarding.haveAccount')}
            </AppText>
          </Pressable>
        </View>

        {result ? (
          <View style={{ gap: 12 }}>
            <AppText size={28} weight="extrabold">
              {t('onboarding.heard')}
            </AppText>
            <AppText color={colors.muted}>{result.transcript}</AppText>
            {result.items.map((item) => (
              <GlassCard key={item.localId}>
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <TypeIcon type={item.type} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <AppText size={12} weight="semibold" color={colors[item.type].icon}>
                      {t(`types.${item.type}`)}
                    </AppText>
                    <AppText weight="bold">{item.title}</AppText>
                    {item.dueAt ? (
                      <AppText size={12} color={colors.muted}>
                        {formatDueLabel(item.dueAt, new Date(), profile.timezone, profile.locale, t('today'), t('tomorrow'), item.allDay)}
                      </AppText>
                    ) : null}
                  </View>
                </View>
              </GlassCard>
            ))}
            {result.items.length === 0 ? <AppText color={colors.muted}>{t('review.empty')}</AppText> : null}
          </View>
        ) : (
          <View style={{ gap: 16 }}>
            <AppText size={34} weight="extrabold" style={{ textAlign: 'center' }}>
              {t('onboarding.s1Title')}
            </AppText>
            <AppText color={colors.muted} style={{ textAlign: 'center' }}>
              {t('onboarding.s1Body')}
            </AppText>
            {stage ? (
              <ProcessingCard title={t(`record.${stage}`)} body={t('record.pendingBody')} />
            ) : (
              <GlassCard>
                <AppText weight="bold" style={{ textAlign: 'center' }}>
                  {t('onboarding.example')}
                </AppText>
              </GlassCard>
            )}
          </View>
        )}

        {result || limited ? (
          <View style={{ gap: 12 }}>
            {limited && !result ? <AppText style={{ textAlign: 'center' }}>{t('onboarding.limit')}</AppText> : null}
            {limited || result?.items.length ? (
              <PrimaryButton
                label={result?.items.length ? t('onboarding.save') : t('auth.signUp')}
                onPress={() => void toSignIn('up')}
              />
            ) : null}
            {result ? <PrimaryButton tone="glass" label={t('onboarding.again')} onPress={discardDraft} /> : null}
          </View>
        ) : (
          <View style={{ alignItems: 'center', gap: 10 }}>
            <RecordOrb
              size={148}
              variant="logo"
              recording={capture.isRecording}
              processing={sorting}
              accessibilityLabel={t('tabs.record')}
              locked={capture.locked}
              onHoldStart={() => void capture.startHold()}
              onHoldEnd={() => void capture.stopAndSubmit()}
              onLock={capture.lock}
              onTap={capture.lock}
              onStop={() => void capture.stopAndSubmit()}
              onToggle={() => void capture.toggle()}
            />
            <AppText size={17} weight="bold" style={{ textAlign: 'center' }}>
              {capture.isRecording ? formatDuration(capture.durationMillis) : stage ? t(`record.${stage}`) : t('record.tapLabel')}
            </AppText>
            {capture.isRecording ? (
              <AppText color={capture.quiet ? colors.danger : colors.muted} style={{ textAlign: 'center' }}>
                {capture.quiet ? t('record.quiet') : t(capture.locked ? 'record.tapToSend' : 'record.slideToLock')}
              </AppText>
            ) : null}
            {capture.error ? (
              <AppText color={colors.danger} style={{ textAlign: 'center' }}>
                {capture.error}
              </AppText>
            ) : null}
            {capture.pending && !sorting ? (
              <PrimaryButton label={t('record.retryKept')} onPress={() => void capture.retryPending()} />
            ) : null}
            <Pressable accessibilityRole="link" hitSlop={6} onPress={() => void Linking.openURL(PRIVACY_URL)}>
              <AppText size={12} color={colors.muted} style={{ textAlign: 'center' }}>
                {t('onboarding.privacy')}
              </AppText>
              <AppText size={12} weight="semibold" color={colors.primary} style={{ textAlign: 'center', marginTop: 4 }}>
                {t('paywall.privacy')}
              </AppText>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </Aurora>
  );
}
