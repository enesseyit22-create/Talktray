import { View } from 'react-native';

import { AppText } from '@/components/ui/primitives';
import { memberInitials, memberTone, type MemberTone } from '@/lib/member-color';
import { useTheme } from '@/theme/ThemeProvider';

export function MemberAvatar({
  name,
  userId,
  size = 36,
  tone,
}: {
  name: string | null | undefined;
  userId: string;
  size?: number;
  tone?: MemberTone;
}) {
  const swatch = tone ?? memberTone(userId);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: swatch.ink,
      }}
    >
      <AppText size={Math.max(11, Math.round(size * 0.36))} weight="bold" color={swatch.onInk}>
        {memberInitials(name)}
      </AppText>
    </View>
  );
}

/** Initials chip plus the person’s name. Same shape on Groups and shared lists. */
export function MemberChip({
  name,
  userId,
  fallback,
  tone,
}: {
  name: string | null | undefined;
  userId: string;
  fallback: string;
  tone?: MemberTone;
}) {
  const { scheme } = useTheme();
  const swatch = tone ?? memberTone(userId);
  const shown = name?.trim() || fallback;
  return (
    <View
      accessibilityLabel={shown}
      style={{
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingLeft: 6,
        paddingRight: 14,
        borderRadius: 999,
        backgroundColor: scheme === 'dark' ? 'rgba(255,255,255,0.08)' : swatch.tile,
      }}
    >
      <MemberAvatar name={shown} userId={userId} size={36} tone={swatch} />
      <AppText weight="semibold" numberOfLines={1}>
        {shown}
      </AppText>
    </View>
  );
}
