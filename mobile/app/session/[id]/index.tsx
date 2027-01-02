import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, Modal,
  ActivityIndicator, Alert, Platform, TextInput as RNTextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useGetSession, useAddSessionSet, useUpdateSessionSet, useUpdatePartnerSessionSet,
  useUpdateSession, useGetSettings, useDeleteSession, useCreateCoopPreset,
  getGetActiveSessionQueryKey, getListSessionsQueryKey,
} from '@/src/api/generated/api';
import { useQueryClient } from '@tanstack/react-query';
import { getErrorMessage } from '@/src/api/customFetch';
import type { SetLog } from '@/src/api/generated/schemas';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';
import { formatDuration, formatRestClock, restRemainingSec } from '@/src/utils/format';

const SESSION_POLL_INTERVAL_MS = 3000;

export default function ActiveSessionScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data: session, isLoading, refetch } = useGetSession(id, {
    query: {
      enabled: !!id,
      refetchInterval: (query) =>
        query.state.data?.finishedAt ? false : SESSION_POLL_INTERVAL_MS,
    },
  });
  const { data: settings } = useGetSettings();
  const addSetMutation = useAddSessionSet();
  const updateSetMutation = useUpdateSessionSet();
  const updatePartnerSetMutation = useUpdatePartnerSessionSet();
  const updateSessionMutation = useUpdateSession();
  const deleteSessionMutation = useDeleteSession();
  const createPresetMutation = useCreateCoopPreset();
  const queryClient = useQueryClient();

  // The shared preset prompt. The name field starts from the session name, as the web prompt does.
  const [showPresetPrompt, setShowPresetPrompt] = useState(false);
  const [presetName, setPresetName] = useState('');

  const isFinished = !!session?.finishedAt;

  // Elapsed timer
  const [elapsed, setElapsed] = useState(0);
  const startTimeRef = useRef<Date | null>(null);

  useEffect(() => {
    if (!session?.startedAt || isFinished) return;
    startTimeRef.current = new Date(session.startedAt);
    const interval = setInterval(() => {
      if (startTimeRef.current) {
        setElapsed(Math.floor((Date.now() - startTimeRef.current.getTime()) / 1000));
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [session?.startedAt, isFinished]);

  // The countdown clock is seeded with 0 and set from a timer callback, so the first render carries
  // no wall-clock value and the effect body calls no setState.
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const first = setTimeout(tick, 0);
    const interval = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, []);

  // The partner set fields keep their own text while the user types and send on blur, as SetRow
  // does. The server row is the fallback, so a refresh shows what the partner's row holds.
  const [partnerDraft, setPartnerDraft] = useState<Record<string, { weight: string; reps: string }>>({});
  const partnerDraftFor = (s: SetLog) =>
    partnerDraft[s.id] ?? { weight: String(s?.weight ?? 0), reps: String(s?.reps ?? 0) };
  const setPartnerDraftField = (s: SetLog, field: 'weight' | 'reps', text: string) =>
    setPartnerDraft((prev) => ({
      ...prev,
      [s.id]: { ...(prev[s.id] ?? partnerDraftFor(s)), [field]: text },
    }));

  // Rest timer. The start instant and the duration are persisted on the session row, so a refresh
  // and the partner's screen both read the same countdown and no per-second write is needed.
  const startRestTimer = useCallback(async () => {
    const duration = settings?.restTimerDefault ?? 90;
    try {
      await updateSessionMutation.mutateAsync({
        id,
        data: { restStartedAt: new Date().toISOString(), restDurationSec: duration },
      });
    } catch (e) {
      // The row was never written, so no countdown starts. Say so, as the web panel does, and
      // re-read the row so the screen keeps the state the server holds.
      const msg = getErrorMessage(e, 'Could not start the rest timer');
      if (Platform.OS === 'web') alert(msg);
      else Alert.alert('Error', msg);
    }
    refetch();
  }, [id, settings?.restTimerDefault, updateSessionMutation, refetch]);

  const skipRest = async () => {
    try {
      await updateSessionMutation.mutateAsync({
        id,
        data: { restStartedAt: null, restDurationSec: null },
      });
    } catch (e) {
      // The row still holds the timer, so the countdown stays up. Say so, as the web panel does,
      // and re-read the row so the screen keeps the state the server holds.
      const msg = getErrorMessage(e, 'Could not cancel the rest timer');
      if (Platform.OS === 'web') alert(msg);
      else Alert.alert('Error', msg);
    }
    refetch();
  };

  // Group sets by exercise
  const setLogs = session?.setLogs ?? [];
  const partnerSets = session?.partner?.setLogs ?? [];
  const partnerCompleted = partnerSets.filter((s) => s?.completed).length;
  const partnerRest = nowMs > 0
    ? restRemainingSec(session?.partner?.restStartedAt, session?.partner?.restDurationSec, nowMs)
    : 0;
  const ownRest = nowMs > 0
    ? restRemainingSec(session?.restStartedAt, session?.restDurationSec, nowMs)
    : 0;
  const exerciseGroups = React.useMemo(() => {
    const map = new Map<string, { name: string; weightType: string; sets: SetLog[] }>();
    for (const s of setLogs) {
      const exId = s?.exerciseId ?? '';
      if (!map.has(exId)) {
        map.set(exId, {
          name: s?.exercise?.name ?? 'Exercise',
          weightType: s?.exercise?.weightType ?? '',
          sets: [],
        });
      }
      map.get(exId)?.sets?.push(s);
    }
    return Array.from(map.entries());
  }, [setLogs]);

  const partnerGroups = React.useMemo(() => {
    const map = new Map<string, { name: string; sets: SetLog[] }>();
    for (const s of partnerSets) {
      const exId = s?.exerciseId ?? '';
      if (!map.has(exId)) map.set(exId, { name: s?.exercise?.name ?? 'Exercise', sets: [] });
      map.get(exId)?.sets?.push(s);
    }
    return Array.from(map.entries());
  }, [partnerSets]);

  const handleToggleSet = async (set: SetLog) => {
    if (isFinished) return;
    try {
      await updateSetMutation.mutateAsync({
        id,
        data: {
          setId: set.id,
          completed: !set.completed,
          weight: set.weight,
          reps: set.reps,
        },
      });
      // startRestTimer re-reads the row itself, so only the un-complete path refetches here.
      if (!set.completed) await startRestTimer();
      else refetch();
    } catch (e) {
      // silently fail
    }
  };

  const handleTogglePartnerSet = async (set: SetLog) => {
    if (isFinished) return;
    try {
      // Only the completed flag: a stale local weight or rep count must not overwrite the
      // partner's numbers. No rest timer starts here, because the partner owns their own timer.
      await updateSetMutation.mutateAsync({
        id,
        data: { partnerSetId: set.id, completed: !set.completed },
      });
      refetch();
    } catch (e) {
      // silently fail
    }
  };

  // The partner's set lives on the partner's session, so the write goes to the partner route and
  // the route mirrors it onto the caller's twin set.
  const handlePartnerSetUpdate = async (setId: string, weight: number, reps: number) => {
    try {
      await updatePartnerSetMutation.mutateAsync({ id, data: { setId, weight, reps } });
    } catch (e) {
      // silently fail
    }
    await refetch();
    // The draft outranks the server row, so a polled value from the partner stays hidden behind the
    // old text. Drop the draft entry once the row is re-read.
    setPartnerDraft((prev) => {
      if (!(setId in prev)) return prev;
      const next = { ...prev };
      delete next[setId];
      return next;
    });
  };

  const handleAddSet = async (exerciseId: string) => {
    if (isFinished) return;
    const exerciseSets = setLogs.filter((s) => s?.exerciseId === exerciseId);
    const lastSet = exerciseSets?.[exerciseSets.length - 1];
    try {
      await addSetMutation.mutateAsync({
        id,
        data: {
          exerciseId,
          setNumber: (exerciseSets?.length ?? 0) + 1,
          weight: lastSet?.weight ?? 0,
          reps: lastSet?.reps ?? 0,
        },
      });
      refetch();
    } catch (e) {
      // silently fail
    }
  };

  const finishSession = async () => {
    try {
      await updateSessionMutation.mutateAsync({
        id,
        data: {
          finishedAt: new Date().toISOString(),
          durationSec: elapsed,
        },
      });
      router.back();
    } catch (e) {
      const msg = getErrorMessage(e, 'Failed to finish workout');
      if (Platform.OS === 'web') alert(msg);
      else Alert.alert('Error', msg);
    }
  };

  const handleFinish = async () => {
    // A co-op session offers the shared preset first, as the web session view does.
    if (session?.coopSessionId) {
      setPresetName(session?.name ?? '');
      setShowPresetPrompt(true);
      return;
    }
    if (Platform.OS === 'web') {
      if (confirm('Finish this workout?')) finishSession();
    } else {
      Alert.alert('Finish Workout', 'Are you sure you want to finish?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Finish', onPress: finishSession },
      ]);
    }
  };

  const savePresetAndFinish = async () => {
    try {
      await createPresetMutation.mutateAsync({ data: { sessionId: id, name: presetName } });
    } catch (e) {
      // The session is not finished, so the prompt stays open for a retry.
      const msg = getErrorMessage(e, 'Could not save the shared preset');
      if (Platform.OS === 'web') alert(msg);
      else Alert.alert('Error', msg);
      return;
    }
    setShowPresetPrompt(false);
    await finishSession();
  };

  const skipPresetSave = async () => {
    setShowPresetPrompt(false);
    await finishSession();
  };

  const handleCancel = async () => {
    const doCancel = async () => {
      try {
        await deleteSessionMutation.mutateAsync({ id });
        queryClient.invalidateQueries({ queryKey: getGetActiveSessionQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListSessionsQueryKey() });
        router.replace('/tabs/workouts');
      } catch (e) {
        const msg = getErrorMessage(e, 'Failed to cancel workout');
        if (Platform.OS === 'web') alert(msg);
        else Alert.alert('Error', msg);
      }
    };
    const body = 'This will permanently delete the workout session and all logged sets. This cannot be undone.';
    if (Platform.OS === 'web') {
      if (confirm(body)) doCancel();
    } else {
      Alert.alert('Cancel Workout', body, [
        { text: 'Keep Workout', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: doCancel },
      ]);
    }
  };

  if (!id || isLoading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={Colors.dark.foreground} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {session?.name ?? 'Session'}
          </Text>
          {!isFinished && (
            <Text style={styles.elapsedText}>{formatDuration(elapsed)}</Text>
          )}
          {isFinished && (
            <Text style={styles.finishedBadge}>Completed</Text>
          )}
        </View>
        <View style={styles.backBtn} />
      </View>

      {/* Rest timer overlay */}
      {ownRest > 0 && (
        <View style={styles.restTimerBar}>
          <Ionicons name="timer" size={18} color="#fff" />
          <Text style={styles.restTimerText}>Rest: {formatRestClock(ownRest)}</Text>
          <Pressable onPress={skipRest} hitSlop={8}>
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        {session?.partner && (
          <View style={styles.partnerPanel} testID="partner-panel">
            <View style={styles.partnerHeader}>
              <Text style={styles.partnerName} numberOfLines={1}>
                {session.partner.name}
              </Text>
              <View style={styles.partnerHeaderRight}>
                {session.partner.restStartedAt && (
                  <Text style={styles.partnerRest}>
                    {partnerRest > 0 ? formatRestClock(partnerRest) : 'Resting'}
                  </Text>
                )}
                <Text style={styles.partnerProgress}>
                  {partnerCompleted}/{partnerSets.length} sets
                </Text>
              </View>
            </View>
            {partnerGroups.map(([exId, group]) => (
              <View key={exId}>
                <Text style={styles.partnerGroupName}>{group.name}</Text>
                {group.sets.map((s) => (
                  <View key={s.id} style={styles.partnerSetRow}>
                    <Text style={styles.partnerSetNumber}>{s?.setNumber ?? 0}</Text>
                    <RNTextInput
                      style={styles.partnerSetInput}
                      value={partnerDraftFor(s).weight}
                      onChangeText={(text) => setPartnerDraftField(s, 'weight', text)}
                      onBlur={() =>
                        handlePartnerSetUpdate(
                          s.id,
                          parseFloat(partnerDraftFor(s).weight) || 0,
                          parseInt(partnerDraftFor(s).reps, 10) || 0,
                        )
                      }
                      keyboardType="numeric"
                      placeholderTextColor={Colors.dark.mutedForeground}
                    />
                    <Text style={styles.partnerSetUnit}>lb ×</Text>
                    <RNTextInput
                      style={styles.partnerSetInput}
                      value={partnerDraftFor(s).reps}
                      onChangeText={(text) => setPartnerDraftField(s, 'reps', text)}
                      onBlur={() =>
                        handlePartnerSetUpdate(
                          s.id,
                          parseFloat(partnerDraftFor(s).weight) || 0,
                          parseInt(partnerDraftFor(s).reps, 10) || 0,
                        )
                      }
                      keyboardType="numeric"
                      placeholderTextColor={Colors.dark.mutedForeground}
                    />
                    <Pressable
                      onPress={() => handleTogglePartnerSet(s)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: !!s?.completed }}
                      hitSlop={8}
                    >
                      <View style={[styles.partnerCheck, s?.completed && styles.partnerCheckDone]}>
                        {s?.completed && <Ionicons name="checkmark" size={14} color={Colors.onPrimary} />}
                      </View>
                    </Pressable>
                  </View>
                ))}
              </View>
            ))}
          </View>
        )}

        {exerciseGroups.map(([exId, group]) => (
          <View key={exId} style={styles.exerciseSection}>
            <View style={styles.exerciseHeader}>
              <Text style={styles.exerciseName}>{group.name}</Text>
              <View style={styles.typeBadge}>
                <Text style={styles.typeBadgeText}>{group.weightType}</Text>
              </View>
            </View>

            <View style={styles.setTableHeader}>
              <Text style={[styles.setHeaderText, { flex: 0.5 }]}>Set</Text>
              <Text style={[styles.setHeaderText, { flex: 1 }]}>Weight</Text>
              <Text style={[styles.setHeaderText, { flex: 1 }]}>Reps</Text>
              <Text style={[styles.setHeaderText, { flex: 0.5 }]}>Done</Text>
            </View>

            {group.sets.map((s) => (
              <SetRow
                key={s.id}
                set={s}
                onToggle={() => handleToggleSet(s)}
                onUpdate={(weight, reps) => {
                  if (isFinished) return;
                  updateSetMutation.mutate(
                    { id, data: { setId: s.id, weight, reps, completed: s.completed } },
                    { onSuccess: () => refetch() },
                  );
                }}
                disabled={isFinished}
              />
            ))}

            {!isFinished && (
              <Pressable style={styles.addSetButton} onPress={() => handleAddSet(exId)}>
                <Ionicons name="add" size={18} color={Colors.primary} />
                <Text style={styles.addSetText}>Add Set</Text>
              </Pressable>
            )}
          </View>
        ))}

        {exerciseGroups.length === 0 && (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No exercises logged yet</Text>
          </View>
        )}
      </ScrollView>

      {!isFinished && (
        <View style={styles.bottomBar}>
          <View style={styles.bottomRow}>
            <Pressable
              style={[styles.cancelButton, deleteSessionMutation.isPending && styles.disabledButton]}
              onPress={handleCancel}
              disabled={deleteSessionMutation.isPending}
            >
              {deleteSessionMutation.isPending ? (
                <ActivityIndicator color={Colors.destructive} />
              ) : (
                <Text style={styles.cancelButtonText}>Cancel</Text>
              )}
            </Pressable>
            <Pressable
              style={[styles.finishButton, updateSessionMutation.isPending && styles.disabledButton]}
              onPress={handleFinish}
              disabled={updateSessionMutation.isPending}
            >
              {updateSessionMutation.isPending ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.finishButtonText}>Finish Workout</Text>
              )}
            </Pressable>
          </View>
        </View>
      )}

      <Modal
        visible={showPresetPrompt}
        transparent
        animationType="slide"
        onRequestClose={skipPresetSave}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={skipPresetSave} />
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Save shared preset</Text>
            <Text style={styles.modalBody}>
              Save this workout so either of you can start it again with your own weights and reps.
            </Text>
            <RNTextInput
              style={styles.modalInput}
              value={presetName}
              onChangeText={setPresetName}
              placeholder="Preset name"
              placeholderTextColor={Colors.dark.mutedForeground}
            />
            <View style={styles.modalRow}>
              <Pressable style={styles.modalSkip} onPress={skipPresetSave}>
                <Text style={styles.modalSkipText}>Skip</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.modalSave,
                  (!presetName.trim() || createPresetMutation.isPending) && styles.disabledButton,
                ]}
                onPress={savePresetAndFinish}
                disabled={!presetName.trim() || createPresetMutation.isPending}
              >
                {createPresetMutation.isPending ? (
                  <ActivityIndicator color={Colors.onPrimary} />
                ) : (
                  <Text style={styles.modalSaveText}>Save</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function SetRow({
  set,
  onToggle,
  onUpdate,
  disabled,
}: {
  set: SetLog;
  onToggle: () => void;
  onUpdate: (weight: number, reps: number) => void;
  disabled: boolean;
}) {
  const [weight, setWeight] = useState(String(set?.weight ?? 0));
  const [reps, setReps] = useState(String(set?.reps ?? 0));

  return (
    <View style={[styles.setRow, set?.completed && styles.setRowCompleted]}>
      <Text style={[styles.setNumber, { flex: 0.5 }]}>{set?.setNumber ?? 0}</Text>
      <View style={{ flex: 1, paddingHorizontal: 4 }}>
        <RNTextInput
          style={styles.setInput}
          value={weight}
          onChangeText={setWeight}
          onBlur={() => onUpdate(parseFloat(weight) || 0, parseFloat(reps) || 0)}
          keyboardType="numeric"
          editable={!disabled}
          placeholderTextColor={Colors.dark.mutedForeground}
        />
      </View>
      <View style={{ flex: 1, paddingHorizontal: 4 }}>
        <RNTextInput
          style={styles.setInput}
          value={reps}
          onChangeText={setReps}
          onBlur={() => onUpdate(parseFloat(weight) || 0, parseFloat(reps) || 0)}
          keyboardType="numeric"
          editable={!disabled}
          placeholderTextColor={Colors.dark.mutedForeground}
        />
      </View>
      <Pressable
        style={[styles.checkBox, set?.completed && styles.checkBoxChecked, { flex: 0.5 }]}
        onPress={onToggle}
        disabled={disabled}
        hitSlop={8}
      >
        {set?.completed && <Ionicons name="checkmark" size={16} color="#fff" />}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.dark.background },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backBtn: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 18, fontFamily: Fonts.heading, color: Colors.dark.foreground },
  elapsedText: { fontSize: 14, fontFamily: Fonts.mono, color: Colors.primary, marginTop: 2 },
  finishedBadge: {
    fontSize: 12,
    fontFamily: Fonts.bodySemiBold,
    color: Colors.primary,
    backgroundColor: Colors.dark.muted,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    marginTop: 4,
    overflow: 'hidden',
  },
  restTimerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    gap: 8,
  },
  restTimerText: { flex: 1, fontSize: 16, fontFamily: Fonts.monoBold, color: '#fff' },
  skipText: { fontSize: 14, fontFamily: Fonts.bodySemiBold, color: '#fff', fontWeight: '600' },
  scrollContent: { paddingHorizontal: Spacing.md, paddingBottom: 120 },
  partnerPanel: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.dark.border,
  },
  partnerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  partnerName: { flex: 1, fontSize: 16, fontFamily: Fonts.display, color: Colors.dark.foreground },
  partnerHeaderRight: { alignItems: 'flex-end' },
  partnerRest: { fontSize: 12, fontFamily: Fonts.mono, color: Colors.primary },
  partnerProgress: { fontSize: 12, fontFamily: Fonts.body, color: Colors.dark.mutedForeground },
  partnerSetRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 4 },
  partnerGroupName: {
    fontSize: 12,
    fontFamily: Fonts.bodyMedium,
    color: Colors.dark.mutedForeground,
    marginTop: Spacing.xs,
    marginBottom: 2,
  },
  partnerSetNumber: { width: 24, fontSize: 12, fontFamily: Fonts.mono, color: Colors.dark.mutedForeground },
  partnerSetInput: {
    flex: 1,
    backgroundColor: Colors.dark.muted,
    borderRadius: Radius.sm,
    paddingVertical: 6,
    paddingHorizontal: 8,
    color: Colors.dark.foreground,
    fontSize: 14,
    fontFamily: Fonts.mono,
    textAlign: 'center',
  },
  partnerSetUnit: { fontSize: 12, fontFamily: Fonts.body, color: Colors.dark.mutedForeground },
  partnerCheck: {
    width: 24,
    height: 24,
    borderRadius: Radius.sm,
    backgroundColor: Colors.dark.muted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  partnerCheckDone: { backgroundColor: Colors.primary },
  exerciseSection: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.dark.border,
  },
  exerciseHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.sm },
  exerciseName: { flex: 1, fontSize: 16, fontFamily: Fonts.bodyMedium, color: Colors.dark.foreground },
  typeBadge: { backgroundColor: Colors.dark.muted, paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.sm },
  typeBadgeText: { fontSize: 11, fontFamily: Fonts.body, color: Colors.dark.mutedForeground, textTransform: 'capitalize' },
  setTableHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 4, paddingHorizontal: 4 },
  setHeaderText: { fontSize: 12, fontFamily: Fonts.body, color: Colors.dark.mutedForeground, textAlign: 'center' },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: Radius.sm,
    marginBottom: 2,
  },
  setRowCompleted: { backgroundColor: 'rgba(34, 197, 94, 0.08)' },
  setNumber: { fontSize: 14, fontFamily: Fonts.mono, color: Colors.dark.mutedForeground, textAlign: 'center' },
  setInput: {
    backgroundColor: Colors.dark.muted,
    borderRadius: Radius.sm,
    paddingVertical: 6,
    paddingHorizontal: 8,
    color: Colors.dark.foreground,
    fontSize: 14,
    fontFamily: Fonts.mono,
    textAlign: 'center',
  },
  checkBox: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: Colors.dark.border,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
  },
  checkBoxChecked: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  addSetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    marginTop: 4,
  },
  addSetText: { fontSize: 14, fontFamily: Fonts.bodySemiBold, color: Colors.primary, marginLeft: 4 },
  emptyContainer: { alignItems: 'center', paddingVertical: Spacing.xxl },
  emptyText: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.mutedForeground },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
    backgroundColor: Colors.dark.background,
    borderTopWidth: 1,
    borderTopColor: Colors.dark.border,
  },
  bottomRow: { flexDirection: 'row', gap: Spacing.sm },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.destructive,
    paddingVertical: 16,
    borderRadius: Radius.md,
    alignItems: 'center',
    minHeight: 52,
    justifyContent: 'center',
  },
  cancelButtonText: { color: Colors.destructive, fontSize: 18, fontFamily: Fonts.bodySemiBold, fontWeight: '600' },
  finishButton: {
    flex: 1,
    backgroundColor: Colors.destructive,
    paddingVertical: 16,
    borderRadius: Radius.md,
    alignItems: 'center',
    minHeight: 52,
    justifyContent: 'center',
  },
  disabledButton: { opacity: 0.6 },
  finishButtonText: { color: '#fff', fontSize: 18, fontFamily: Fonts.bodySemiBold, fontWeight: '600' },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: Colors.dark.background },
  scrim: { backgroundColor: Colors.dark.background, opacity: 0.8 },
  modalContent: {
    backgroundColor: Colors.dark.card,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.dark.border,
  },
  modalTitle: { fontSize: 18, fontFamily: Fonts.display, color: Colors.dark.foreground, marginBottom: Spacing.xs },
  modalBody: { fontSize: 13, fontFamily: Fonts.body, color: Colors.dark.mutedForeground, marginBottom: Spacing.md },
  modalInput: {
    backgroundColor: Colors.dark.muted,
    borderRadius: Radius.md,
    paddingVertical: 12,
    paddingHorizontal: Spacing.md,
    color: Colors.dark.foreground,
    fontSize: 15,
    fontFamily: Fonts.body,
    marginBottom: Spacing.md,
  },
  modalRow: { flexDirection: 'row', gap: Spacing.sm },
  modalSkip: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    paddingVertical: 14,
    borderRadius: Radius.md,
    alignItems: 'center',
  },
  modalSkipText: { fontSize: 16, fontFamily: Fonts.bodySemiBold, color: Colors.dark.foreground },
  modalSave: {
    flex: 1,
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: Radius.md,
    alignItems: 'center',
  },
  modalSaveText: { fontSize: 16, fontFamily: Fonts.bodySemiBold, color: Colors.onPrimary },
});
