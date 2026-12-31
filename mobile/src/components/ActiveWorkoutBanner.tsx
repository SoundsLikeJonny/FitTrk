import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGetActiveSession } from '@/src/api/generated/api';
import { CoopBadge } from '@/src/components/CoopBadge';
import { Colors, Fonts, Spacing } from '@/src/theme';
import { formatDuration } from '@/src/utils/format';

export function ActiveWorkoutBanner() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data: session } = useGetActiveSession({
    query: { refetchInterval: 10000 },
  });

  const [elapsed, setElapsed] = useState(0);
  const startedAt = session?.startedAt;

  useEffect(() => {
    if (!startedAt) return;
    const started = new Date(startedAt).getTime();
    const update = () => setElapsed(Math.floor((Date.now() - started) / 1000));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [startedAt]);

  if (!session) return null;

  const id = session.id;
  const setLogs = session?.setLogs ?? [];
  const currentSet = setLogs.find((s) => !s?.completed);
  const completedCount = setLogs.filter((s) => s?.completed).length;
  const totalCount = setLogs.length;

  let setInfo: string;
  if (currentSet) {
    const exerciseName = currentSet?.exercise?.name ?? 'Exercise';
    const weight = currentSet?.weight ?? 0;
    const reps = currentSet?.reps ?? 0;
    setInfo = `${exerciseName} · Set ${currentSet?.setNumber ?? 1} · ${weight}lb × ${reps}`;
  } else if (totalCount > 0) {
    setInfo = 'All sets complete — finish workout';
  } else {
    setInfo = 'Tap to start logging sets';
  }

  return (
    <Pressable
      style={[styles.banner, { paddingTop: insets.top + Spacing.sm }]}
      onPress={() => router.push(`/session/${id}`)}
      accessibilityRole="button"
      accessibilityLabel={`Active workout ${session?.name ?? 'Workout'}`}
    >
      <Ionicons name="barbell" size={16} color={Colors.dark.foreground} />
      <View style={styles.center}>
        <View style={styles.titleRow}>
          <Text style={styles.name} numberOfLines={1}>
            {session?.name ?? 'Active Workout'}
          </Text>
          {session?.coopSessionId ? <CoopBadge /> : null}
          <Text style={styles.timer}>{formatDuration(elapsed)}</Text>
          {totalCount > 0 && (
            <Text style={styles.count}>
              {completedCount}/{totalCount}
            </Text>
          )}
        </View>
        <Text style={styles.setInfo} numberOfLines={1}>
          {setInfo}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={Colors.dark.foreground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  center: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  name: {
    flexShrink: 1,
    fontSize: 14,
    fontFamily: Fonts.bodyMedium,
    color: Colors.dark.foreground,
  },
  timer: { fontSize: 12, fontFamily: Fonts.mono, color: Colors.dark.foreground },
  count: { fontSize: 12, fontFamily: Fonts.body, color: Colors.dark.foreground },
  setInfo: {
    fontSize: 12,
    fontFamily: Fonts.body,
    color: Colors.dark.foreground,
    marginTop: 2,
  },
});
