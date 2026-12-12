import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Aurora } from '@/components/Aurora';
import { BackHeader } from '@/components/BackHeader';
import { ConfirmDelete } from '@/components/ConfirmDelete';
import { MemberChip } from '@/components/MemberChip';
import { AppText, EmptyState, Field, GlassCard, PrimaryButton } from '@/components/ui/primitives';
import { useApp } from '@/data/AppProvider';
import { useI18n } from '@/i18n';
import { classifyCircleError } from '@/lib/circle-error';
import { assignMemberTones } from '@/lib/member-color';
import { formatInviteCode, inviteLink, normalizeInviteCode } from '@/services/shared-lists';
import {
  createCircle,
  createCircleList,
  joinCircle,
  leaveCircle,
  loadCircleBoard,
  type CircleBoard,
} from '@/services/circles';
import { useTheme } from '@/theme/ThemeProvider';

export function GroupsScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const app = useApp();
  const [groups, setGroups] = useState<CircleBoard[] | null>(null);
  const [composer, setComposer] = useState<'create' | 'join' | null>(null);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('👥');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<CircleBoard | null>(null);
  const reload = useCallback(() => {
    loadCircleBoard()
      .then((next) => {
        setGroups(next);
        setError(null);
      })
      .catch((caught) => setError(t(`groups.${classifyCircleError(caught) === 'notFound' ? 'errorNotFound' : classifyCircleError(caught) === 'full' ? 'errorFull' : 'errorNetwork'}`)));
  }, [t]);
  useFocusEffect(reload);

  const fail = (caught: unknown) => {
    const kind = classifyCircleError(caught);
    setError(t(kind === 'notFound' ? 'groups.errorNotFound' : kind === 'full' ? 'groups.errorFull' : 'groups.errorNetwork'));
  };

  const share = (group: CircleBoard) => {
    const pretty = formatInviteCode(group.inviteCode);
    void Share.share({ message: t('groups.invite', { name: group.name, code: pretty, link: inviteLink(group.inviteCode) }) });
  };

  return (
    <Aurora>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingTop: Math.max(insets.top, 16) + 8, gap: 14, paddingBottom: 40 }}
      >
        <BackHeader />
        <AppText size={32} weight="extrabold">
          {t('groups.title')}
        </AppText>
        <AppText color={colors.muted}>{t('groups.hint')}</AppText>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <PrimaryButton
              label={app.usage.isPro ? t('groups.create') : t('shared.createPro')}
              onPress={() => {
                // Groups are a Pro feature (paywall: shared lists with family). Joining stays free.
                if (!app.usage.isPro) {
                  router.push('/paywall');
                  return;
                }
                setComposer((value) => (value === 'create' ? null : 'create'));
              }}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <PrimaryButton tone="glass" label={t('groups.join')} onPress={() => setComposer((value) => (value === 'join' ? null : 'join'))} />
          </View>
        </View>
        {composer === 'create' ? (
          <GlassCard style={{ gap: 10 }}>
            <Field label={t('groups.name')} value={name} onChangeText={setName} autoCapitalize="words" />
            <Field label={t('groups.emoji')} value={emoji} onChangeText={setEmoji} autoCapitalize="none" />
            <PrimaryButton
              label={t('groups.create')}
              loading={busy}
              onPress={() => {
                setError(null);
                setBusy(true);
                void createCircle(name || t('groups.defaultName'), emoji)
                  .then(() => {
                    setName('');
                    setComposer(null);
                    reload();
                  })
                  .catch(fail)
                  .finally(() => setBusy(false));
              }}
            />
          </GlassCard>
        ) : null}
        {composer === 'join' ? (
          <GlassCard style={{ gap: 10 }}>
            <AppText color={colors.muted}>{t('shared.joinBody')}</AppText>
            <Field label={t('groups.code')} value={code} onChangeText={(value) => setCode(value.toUpperCase())} autoCapitalize="none" />
            <PrimaryButton
              label={t('groups.join')}
              loading={busy}
              disabled={normalizeInviteCode(code).length !== 8}
              onPress={() => {
                setError(null);
                setBusy(true);
                void joinCircle(code)
                  .then(() => {
                    setCode('');
                    setComposer(null);
                    reload();
                  })
                  .catch(fail)
                  .finally(() => setBusy(false));
              }}
            />
          </GlassCard>
        ) : null}
        {error ? <AppText color={colors.danger}>{error}</AppText> : null}
        {groups?.length === 0 ? <EmptyState title={t('groups.emptyTitle')} body={t('groups.emptyBody')} /> : null}
        {groups?.map((group) => (
          <GroupCard
            key={group.id}
            group={group}
            mine={group.ownerId === app.user?.id}
            onShare={() => share(group)}
            onAddList={() => {
              if (!app.usage.isPro) {
                router.push('/paywall');
                return;
              }
              void createCircleList(group.id, t('shared.defaultName'))
                .then((list) => router.push({ pathname: '/lists/[id]', params: { id: list.id } }))
                .catch(fail);
            }}
            onOpenList={(id) => router.push({ pathname: '/lists/[id]', params: { id } })}
            onDanger={() => setConfirm(group)}
          />
        ))}
      </ScrollView>
      <ConfirmDelete
        visible={Boolean(confirm)}
        title={t(confirm && confirm.ownerId === app.user?.id ? 'groups.deleteTitle' : 'groups.leaveTitle')}
        body={t(confirm && confirm.ownerId === app.user?.id ? 'groups.deleteBody' : 'groups.leaveBody')}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const target = confirm;
          setConfirm(null);
          if (!target) return;
          void leaveCircle(target.id)
            .then(reload)
            .catch(fail);
        }}
      />
    </Aurora>
  );
}

function GroupCard({
  group,
  mine,
  onShare,
  onAddList,
  onOpenList,
  onDanger,
}: {
  group: CircleBoard;
  mine: boolean;
  onShare: () => void;
  onAddList: () => void;
  onOpenList: (id: string) => void;
  onDanger: () => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const codeRef = useRef<TextInput>(null);
  const pretty = formatInviteCode(group.inviteCode);
  const tones = assignMemberTones(group.members.map((member) => member.userId));
  return (
    <GlassCard style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 16,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.task.tile,
          }}
        >
          <AppText size={22}>{group.emoji || '👥'}</AppText>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <AppText weight="extrabold" size={20} numberOfLines={2}>
            {group.name}
          </AppText>
          <AppText size={13} color={colors.muted}>
            {t('groups.members', { count: group.members.length })}
          </AppText>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {group.members.map((member) => (
          <MemberChip
            key={member.userId}
            userId={member.userId}
            name={member.displayName}
            fallback={t('shared.someone')}
            tone={tones.get(member.userId)}
          />
        ))}
      </View>
      <AppText weight="semibold">{t('groups.lists')}</AppText>
      {group.lists.length === 0 ? <AppText color={colors.muted}>{t('groups.noLists')}</AppText> : null}
      {group.lists.map((list) => (
        <Pressable key={list.id} accessibilityRole="button" onPress={() => onOpenList(list.id)} style={{ minHeight: 48, justifyContent: 'center' }}>
          <AppText weight="semibold" color={colors.primary}>
            {list.name}
          </AppText>
        </Pressable>
      ))}
      <TextInput
        ref={codeRef}
        value={pretty}
        editable={false}
        selectTextOnFocus
        accessibilityLabel={t('groups.code')}
        style={{
          minHeight: 48,
          textAlign: 'center',
          fontSize: 22,
          letterSpacing: 3,
          fontWeight: '700',
          color: colors.text,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.glassBorder,
          backgroundColor: colors.field,
        }}
      />
      <AppText size={12} color={colors.muted}>
        {t('groups.copyHint')}
      </AppText>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PrimaryButton label={t('groups.share')} onPress={onShare} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PrimaryButton tone="glass" label={t('groups.copy')} onPress={() => codeRef.current?.focus()} />
        </View>
      </View>
      <PrimaryButton tone="glass" label={t('groups.addList')} onPress={onAddList} />
      <PrimaryButton tone="glass" label={mine ? t('groups.delete') : t('groups.leave')} onPress={onDanger} />
    </GlassCard>
  );
}
