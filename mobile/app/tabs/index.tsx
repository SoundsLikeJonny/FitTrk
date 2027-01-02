import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, Pressable, ScrollView,
  ActivityIndicator, RefreshControl, Alert, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useGetDailyLog, useDeleteFoodEntry, useGetSettings, useGetSuggestedFoods, useAddFoodEntry,
  useGetPartner, useGetPartnerDailyLog, useDeletePartnerDailyLogEntry,
} from '@/src/api/generated/api';
import { getErrorMessage } from '@/src/api/customFetch';
import type { FoodEntry } from '@/src/api/generated/schemas';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';
import { CoopBadge } from '@/src/components/CoopBadge';
import { EditEntrySheet } from '@/src/components/EditEntrySheet';
import { calcEntryMacros, calcDayTotals, calcTargets, barTone } from '@/src/utils/macros';
import type { BarTone, MacroTotals, Targets } from '@/src/utils/macros';
import { formatMacroTarget, todayStr } from '@/src/utils/format';
import { MACROS } from '@/src/types';

const TARGET_KEY = { protein: 'proteinTarget', carbs: 'carbTarget', fat: 'fatMin' } as const;

// Only protein carries a floor. Carbs and fat have a target and no minimum, so this map is
// deliberately partial and every read goes through hasMin().
const MIN_KEY = { protein: 'proteinMin' } as const;

type MacroTargetKey = keyof typeof TARGET_KEY;

// The row order the web card draws at app/(app)/today/_components/today-view.tsx:248-251:
// Calories, Protein, Fat, Carbs. MACROS orders carbs before fat, so mapping it directly would swap
// rows 3 and 4 between the surfaces. MACROS keeps its own order: EditEntrySheet maps all four.
const MACRO_ROW_ORDER = ['protein', 'fat', 'carbs'] as const;

// MACROS is a static list, so every key in MACRO_ROW_ORDER has an entry. Building the rows once
// keeps the render free of a search and keeps m.key narrowed to a key TARGET_KEY accepts.
const MACRO_ROWS = MACRO_ROW_ORDER.map((key) => {
  const info = MACROS.find((m) => m.key === key);
  if (!info) throw new Error(`MACROS has no ${key} entry`);
  return { ...info, key };
});

// The fill color for each tone barTone can return. A null tone keeps the bar's own macro color.
const TONE_COLOR: Record<BarTone, string> = {
  success: Colors.success,
  warning: Colors.warning,
  destructive: Colors.destructive,
};

const hasMin = (key: MacroTargetKey): key is keyof typeof MIN_KEY => key in MIN_KEY;

type MacroState = 'no-target' | 'at-target' | 'at-min' | 'below-min' | 'below-target';

// Mirrors the web bar at app/(app)/today/_components/macro-bar.tsx:25-34, so both surfaces
// report the same state for the same totals and targets.
function macroState(value: number, target: number, min: number): MacroState {
  if (target <= 0) return 'no-target';
  if (value >= target) return 'at-target';
  if (min > 0 && Math.round(value) >= Math.round(min)) return 'at-min';
  if (min > 0) return 'below-min';
  return 'below-target';
}

const clampPct = (value: number, target: number) =>
  target > 0 ? Math.min(Math.max((value / target) * 100, 0), 100) : 0;

// This screen is React Native and never server-rendered, so the header label is read at render
// rather than held in state; the helper keeps the call out of the JSX container the SSR lint
// flags, without blanking the header on first paint.
function headerDateLabel() {
  return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

// The one macro summary renderer. Both cards use it, so the mine card and the partner card cannot
// drift in row order, minimum marker or state. The partner card passes the partner's own targets.
// maintenance is not read here, and the partner targets no longer carry it, so the prop omits it.
type SummaryTargets = Omit<Targets, 'maintenance'>;

function MacroSummary({ totals, targets }: { totals: MacroTotals; targets: SummaryTargets }) {
  const calTone = barTone('cal', totals.cal, targets.calorieMax, {
    cutDeficit: targets.cutDeficit,
  });
  return (
    <>
      <View style={styles.calRow}>
        <Text style={[styles.calNumber, { color: calTone ? TONE_COLOR[calTone] : Colors.primary }]}>
          {totals.cal}
        </Text>
        <Text style={styles.calLabel}> / {targets.calorieMax} kcal</Text>
      </View>
      <View style={styles.calBarWrap}>
        <View style={styles.progressBarContainer}>
          <View
            style={[
              styles.progressBarFill,
              {
                backgroundColor: calTone ? TONE_COLOR[calTone] : Colors.primary,
                width: `${clampPct(totals.cal, targets.calorieMax)}%`,
              },
            ]}
          />
        </View>
        {targets.calorieMax > 0 && (
          <View
            testID="cal-ideal-marker"
            accessible={false}
            pointerEvents="none"
            style={[
              styles.calIdealMarker,
              { left: `${clampPct(targets.calorieMax - targets.cutDeficit, targets.calorieMax)}%` },
            ]}
          />
        )}
      </View>
      <View style={styles.macroRow}>
        {MACRO_ROWS.map((m) => {
          const value = totals[m.key];
          const target = targets[TARGET_KEY[m.key]];
          const min = hasMin(m.key) ? targets[MIN_KEY[m.key]] : 0;
          const state = macroState(value, target, min);
          const hasTarget = target > 0;
          const minPct = hasTarget && min > 0 ? clampPct(min, target) : null;
          const tone = barTone(m.key, value, target, { proteinMin: min > 0 ? min : undefined });
          return (
            <View key={m.key} style={styles.macroItem} testID={`macro-${m.key}-${state}`}>
              <Text style={styles.macroLabel}>{m.label}</Text>
              <Text
                style={[
                  styles.macroValue,
                  { color: tone ? TONE_COLOR[tone] : (state === 'below-min' ? Colors.dark.mutedForeground : m.color) },
                ]}
              >
                {value}g
              </Text>
              <Text style={styles.macroTarget}>{formatMacroTarget(target, min)}</Text>
              <View
                style={styles.macroBarWrap}
                accessible
                accessibilityRole={hasTarget ? 'progressbar' : 'image'}
                accessibilityLabel={hasTarget ? m.label : `${m.label}: ${value} g, no target set`}
                accessibilityValue={
                  hasTarget
                    ? {
                        text: `${Math.round(value)} of ${Math.round(target)} g${
                          min > 0 ? `, minimum ${Math.round(min)} g` : ''
                        }`,
                      }
                    : undefined
                }
              >
                <View style={styles.macroBar}>
                  <View
                    style={[
                      styles.macroBarFill,
                      {
                        backgroundColor: tone ? TONE_COLOR[tone] : m.color,
                        width: `${clampPct(value, target)}%`,
                        opacity: state === 'below-min' ? 0.6 : 1,
                      },
                    ]}
                  />
                </View>
                {minPct !== null && (
                  <View
                    testID={`macro-min-marker-${m.key}`}
                    accessible={false}
                    pointerEvents="none"
                    style={[
                      styles.macroMinMarker,
                      {
                        left: `${minPct}%`,
                        transform: [{ translateX: minPct >= 100 ? -2 : -1 }],
                      },
                    ]}
                  />
                )}
              </View>
            </View>
          );
        })}
      </View>
    </>
  );
}

export default function TodayScreen() {
  const router = useRouter();
  const dateStr = todayStr();
  const { data: dailyLog, isLoading, refetch, error: logError } = useGetDailyLog({ date: dateStr });
  const { data: settings, refetch: refetchSettings } = useGetSettings();
  const { data: suggested, refetch: refetchSuggested } = useGetSuggestedFoods();
  const { data: partnership } = useGetPartner();
  const deleteMutation = useDeleteFoodEntry();
  const deletePartnerMutation = useDeletePartnerDailyLogEntry();
  const addEntryMutation = useAddFoodEntry();
  const [refreshing, setRefreshing] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [view, setView] = useState<'mine' | 'partner'>('mine');
  const partnerAccepted = partnership?.partnership?.status === 'accepted';
  const partnerViewActive = partnerAccepted && view === 'partner';
  // The partner day is read only while the partner segment is selected: the query is disabled
  // otherwise, and the focus and refresh handlers skip the refetch for the same reason.
  const { data: partnerDay, refetch: refetchPartnerDay } = useGetPartnerDailyLog(
    { date: dateStr },
    { query: { enabled: partnerViewActive } },
  );
  // refetch() bypasses enabled: false, so the focus and refresh handlers read this ref rather than
  // the render value. Listing the segment in their deps would re-run every refetch on each press.
  const partnerViewActiveRef = useRef(partnerViewActive);
  useEffect(() => {
    partnerViewActiveRef.current = partnerViewActive;
  }, [partnerViewActive]);

  // A partnership that stops being accepted takes the partner segment with it, so the screen
  // cannot stay on a day it may no longer read.
  useEffect(() => {
    if (!partnerAccepted) setView('mine')
  }, [partnerAccepted])

  useFocusEffect(
    useCallback(() => {
      refetch();
      // Settings are refetched too: a sex change made on the Settings tab must reach this card
      // on focus rather than waiting for the tab to remount.
      refetchSettings();
      // The suggested counts move after a quick-add on any surface, so the strip is refreshed too.
      refetchSuggested();
      // The partner day is its own query, so a focus must refresh it or the partner card stays
      // stale after a change made on the other surface.
      if (partnerViewActiveRef.current) refetchPartnerDay();
    }, [refetch, refetchSettings, refetchSuggested, refetchPartnerDay]),
  );

  const entries = dailyLog?.entries ?? [];
  // The sheet reads the entry from the list, not from a stored copy: a reopen before the refetch
  // resolves must show the saved values, not the pre-save object.
  const editingEntry = entries.find((e) => e.id === editingEntryId) ?? null;
  const totals = calcDayTotals(entries);
  const targets = calcTargets(settings);
  const suggestedFoods = suggested ?? [];
  const partnerEntries = partnerDay?.entries ?? [];
  const partnerTotals = calcDayTotals(partnerEntries);
  const partnerTargets = partnerDay?.targets ?? null;

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      refetch(),
      partnerViewActiveRef.current ? refetchPartnerDay() : Promise.resolve(),
    ]);
    setRefreshing(false);
  };

  const confirmDelete = (doDelete: () => void) => {
    if (Platform.OS === 'web') {
      if (confirm('Remove this entry?')) doDelete();
    } else {
      Alert.alert('Remove Entry', 'Remove this food entry?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: doDelete },
      ]);
    }
  };

  const handleDelete = (id: string) => {
    confirmDelete(() => {
      deleteMutation.mutate(
        { id },
        { onSuccess: () => refetch(), onError: (e) => {
          if (Platform.OS === 'web') alert(getErrorMessage(e));
          else Alert.alert('Error', getErrorMessage(e));
        }},
      );
    });
  };

  // Removes the partner's row only: the caller's own co-op twin is a separate row and stays.
  const handlePartnerDelete = (id: string) => {
    confirmDelete(() => {
      deletePartnerMutation.mutate(
        { id },
        { onSuccess: () => refetchPartnerDay(), onError: (e) => {
          if (Platform.OS === 'web') alert(getErrorMessage(e));
          else Alert.alert('Error', getErrorMessage(e));
        }},
      );
    });
  };

  // A quick-add sends no amountG and no coop key: the entry takes the food's typical amount and
  // stays private to this user.
  const quickAdd = (foodId: string) => {
    addEntryMutation.mutate(
      { data: { date: dateStr, foodId, multiplier: 1 } },
      {
        onSuccess: () => {
          refetch();
          refetchSuggested();
        },
        onError: (e) => {
          if (Platform.OS === 'web') alert(getErrorMessage(e));
          else Alert.alert('Error', getErrorMessage(e));
        },
      },
    );
  };

  const renderEntry = ({ item }: { item: FoodEntry }) => {
    const macros = calcEntryMacros(item);
    const multiplier = item?.multiplier ?? 1;
    const grams = Math.round(item?.amountG ?? item?.food?.typicalG ?? 0);
    return (
      <View style={styles.entryCard}>
        <Pressable
          style={styles.entryContent}
          onPress={() => setEditingEntryId(item.id)}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${item?.food?.name ?? 'entry'}`}
        >
          <View style={styles.entryNameRow}>
            <Text style={styles.entryName} numberOfLines={1}>
              {item?.food?.name ?? 'Unknown'}
            </Text>
            {item?.coopGroupId ? <CoopBadge accessibilityLabel="Shared" /> : null}
          </View>
          <Text style={styles.entryMacros}>
            {macros.cal} cal · {macros.protein}p · {macros.carbs}c · {macros.fat}f
          </Text>
          <Text style={styles.entryMultiplier}>
            {multiplier !== 1 ? `×${multiplier} · ` : ''}{grams}g
          </Text>
        </Pressable>
        <Pressable
          style={styles.deleteButton}
          onPress={() => handleDelete(item?.id)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item?.food?.name ?? 'entry'}`}
        >
          <Ionicons name="trash-outline" size={18} color={Colors.destructive} />
        </Pressable>
      </View>
    );
  };

  // A partner row opens no edit sheet and no press target; its only control is the confirmed
  // remove, which deletes the partner's row and leaves the caller's own twin.
  const renderPartnerEntry = ({ item }: { item: FoodEntry }) => {
    const macros = calcEntryMacros(item);
    const multiplier = item?.multiplier ?? 1;
    const grams = Math.round(item?.amountG ?? item?.food?.typicalG ?? 0);
    return (
      <View style={styles.entryCard} testID={`partner-entry-${item.id}`}>
        <View style={styles.entryContent}>
          <View style={styles.entryNameRow}>
            <Text style={styles.entryName} numberOfLines={1}>
              {item?.food?.name ?? 'Unknown'}
            </Text>
            {item?.coopGroupId ? <CoopBadge accessibilityLabel="Shared" /> : null}
          </View>
          <Text style={styles.entryMacros}>
            {macros.cal} cal · {macros.protein}p · {macros.carbs}c · {macros.fat}f
          </Text>
          <Text style={styles.entryMultiplier}>
            {multiplier !== 1 ? `×${multiplier} · ` : ''}{grams}g
          </Text>
        </View>
        <Pressable
          style={styles.deleteButton}
          onPress={() => handlePartnerDelete(item?.id)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item?.food?.name ?? 'entry'}`}
        >
          <Ionicons name="trash-outline" size={18} color={Colors.destructive} />
        </Pressable>
      </View>
    );
  };

  if (isLoading && !dailyLog) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Today</Text>
        <Text style={styles.headerDate}>{headerDateLabel()}</Text>
      </View>

      <FlatList
        data={view === 'partner' ? partnerEntries : entries}
        keyExtractor={(item) => item?.id ?? Math.random().toString()}
        renderItem={view === 'partner' ? renderPartnerEntry : renderEntry}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />
        }
        ListHeaderComponent={
          <>
            {partnerAccepted && (
              <View style={styles.segmentRow}>
                {(['mine', 'partner'] as const).map((v) => (
                  <Pressable
                    key={v}
                    style={[styles.segment, view === v && styles.segmentActive]}
                    onPress={() => setView(v)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: view === v }}
                    accessibilityLabel={v === 'mine' ? 'Mine' : 'Partner'}
                  >
                    <Text style={[styles.segmentText, view === v && styles.segmentTextActive]}>
                      {v === 'mine' ? 'Mine' : 'Partner'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            {view === 'partner' ? (
              <View style={styles.summaryCard} testID="partner-totals">
                <Text style={styles.partnerName}>{partnerDay?.partnerName ?? 'Partner'}</Text>
                {partnerTargets ? (
                  <MacroSummary totals={partnerTotals} targets={partnerTargets} />
                ) : (
                  <View style={styles.macroRow}>
                    {([
                      ['cal', partnerTotals.cal, ''],
                      ['protein', partnerTotals.protein, 'g'],
                      ['carbs', partnerTotals.carbs, 'g'],
                      ['fat', partnerTotals.fat, 'g'],
                    ] as const).map(([label, value, unit]) => (
                      <View key={label} style={styles.macroItem}>
                        <Text style={styles.macroValue}>{value}{unit}</Text>
                        <Text style={styles.macroLabel}>{label}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            ) : (
            <View style={styles.summaryCard}>
              <MacroSummary totals={totals} targets={targets} />
            </View>
            )}
          </>
        }
        ListEmptyComponent={
          view === 'partner' ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="restaurant-outline" size={48} color={Colors.dark.mutedForeground} />
              <Text style={styles.emptyTitle}>No food logged</Text>
            </View>
          ) : logError ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>Failed to load food log</Text>
              <Pressable style={styles.retryButton} onPress={() => refetch()}>
                <Text style={styles.retryText}>Retry</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <Ionicons name="restaurant-outline" size={48} color={Colors.dark.mutedForeground} />
              <Text style={styles.emptyTitle}>No food logged today</Text>
              <Text style={styles.emptyText}>Add your first meal</Text>
            </View>
          )
        }
        ListFooterComponent={
          <>
            {view !== 'partner' && suggestedFoods.length > 0 && (
              <View style={styles.suggestedStrip} testID="suggested-strip">
                <Text style={styles.suggestedTitle}>Suggested</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.suggestedRow}
                >
                  {suggestedFoods.map((food) => (
                    <Pressable
                      key={food.id}
                      style={({ pressed }) => [styles.suggestedChip, pressed && styles.pressed]}
                      onPress={() => quickAdd(food.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${food.name} to today`}
                    >
                      <Text style={styles.suggestedChipName} numberOfLines={1}>
                        {food.name}
                      </Text>
                      <Text style={styles.suggestedChipMeta}>
                        {food.count}× · {Math.round(food.typicalG)}g
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            )}
          </>
        }
      />

      {view !== 'partner' && (
        <Pressable
          style={styles.fab}
          onPress={() => router.push('/food-picker')}
        >
          <Ionicons name="add" size={28} color="#fff" />
          <Text style={styles.fabText}>Add Food</Text>
        </Pressable>
      )}

      <EditEntrySheet
        entry={editingEntry}
        onClose={() => setEditingEntryId(null)}
        onSaved={() => refetch()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.dark.background },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, paddingBottom: Spacing.sm },
  headerTitle: { fontSize: 28, fontFamily: Fonts.display, color: Colors.dark.foreground, letterSpacing: -0.5 },
  headerDate: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.mutedForeground, marginTop: 2 },
  listContent: { paddingHorizontal: Spacing.md, paddingBottom: 100 },
  segmentRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    backgroundColor: Colors.dark.muted,
    borderRadius: Radius.md,
    padding: Spacing.xs,
    marginBottom: Spacing.md,
  },
  segment: { flex: 1, alignItems: 'center', paddingVertical: Spacing.sm, borderRadius: Radius.sm },
  segmentActive: { backgroundColor: Colors.dark.card },
  segmentText: { fontSize: 14, fontFamily: Fonts.bodyMedium, color: Colors.dark.mutedForeground },
  segmentTextActive: { color: Colors.dark.foreground },
  partnerName: {
    fontSize: 12,
    fontFamily: Fonts.bodySemiBold,
    color: Colors.dark.mutedForeground,
    letterSpacing: 0.5,
    marginBottom: Spacing.sm,
  },
  summaryCard: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.dark.border,
  },
  suggestedStrip: { marginBottom: Spacing.md },
  suggestedTitle: {
    fontSize: 12,
    fontFamily: Fonts.bodySemiBold,
    color: Colors.dark.mutedForeground,
    letterSpacing: 0.5,
    marginBottom: Spacing.xs,
  },
  suggestedRow: { gap: Spacing.sm, paddingRight: Spacing.md },
  suggestedChip: {
    backgroundColor: Colors.dark.card,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    maxWidth: 180,
  },
  suggestedChipName: { fontSize: 14, fontFamily: Fonts.bodyMedium, color: Colors.dark.foreground },
  suggestedChipMeta: {
    fontSize: 11,
    fontFamily: Fonts.mono,
    color: Colors.dark.mutedForeground,
    marginTop: 2,
  },
  pressed: { opacity: 0.8 },
  calRow: { flexDirection: 'row', alignItems: 'baseline', marginBottom: Spacing.sm },
  calNumber: { fontSize: 36, fontFamily: Fonts.monoBold },
  calLabel: { fontSize: 16, fontFamily: Fonts.mono, color: Colors.dark.mutedForeground },
  calBarWrap: { width: '100%' },
  progressBarContainer: {
    height: 8,
    backgroundColor: Colors.dark.muted,
    borderRadius: Radius.full,
    overflow: 'hidden',
    marginBottom: Spacing.lg,
  },
  // Sits outside the clipped track so the tick can extend above and below the 8-point bar. The
  // fixed height keeps the tick on the bar; the wrapper also holds the 24-point margin below it.
  calIdealMarker: {
    position: 'absolute',
    top: -4,
    height: 16,
    width: 2,
    borderRadius: Radius.full,
    backgroundColor: Colors.dark.foreground,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: Colors.primary,
    borderRadius: Radius.full,
  },
  macroRow: { flexDirection: 'row', justifyContent: 'space-between' },
  macroItem: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  macroLabel: { fontSize: 12, fontFamily: Fonts.body, color: Colors.dark.mutedForeground, marginBottom: 4 },
  macroValue: { fontSize: 18, fontFamily: Fonts.monoBold },
  // Two reserved lines keep the three bars on one line: protein renders a minimum, carbs and fat do not.
  macroTarget: { fontSize: 12, fontFamily: Fonts.mono, color: Colors.dark.mutedForeground, marginBottom: 6, lineHeight: 16, minHeight: 32 },
  macroBarWrap: { width: '100%' },
  macroBar: {
    width: '100%',
    height: 4,
    backgroundColor: Colors.dark.muted,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  macroBarFill: { height: '100%', borderRadius: Radius.full },
  // Sits outside the clipped track so the tick can extend above and below the 4-point bar.
  macroMinMarker: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    width: 2,
    borderRadius: Radius.full,
    backgroundColor: Colors.dark.foreground,
  },
  entryCard: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    flexDirection: 'row',
    alignItems: 'center',
  },
  entryContent: { flex: 1 },
  entryNameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  entryName: { fontSize: 16, fontFamily: Fonts.bodyMedium, color: Colors.dark.foreground, flexShrink: 1 },
  entryMacros: { fontSize: 13, fontFamily: Fonts.mono, color: Colors.dark.mutedForeground, marginTop: 2 },
  entryMultiplier: { fontSize: 12, fontFamily: Fonts.mono, color: Colors.primary, marginTop: 2 },
  deleteButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.sm,
  },
  emptyContainer: { alignItems: 'center', paddingVertical: Spacing.xxl },
  emptyTitle: { fontSize: 18, fontFamily: Fonts.heading, color: Colors.dark.foreground, marginTop: Spacing.md },
  emptyText: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.mutedForeground, marginTop: Spacing.xs },
  retryButton: {
    marginTop: Spacing.md,
    backgroundColor: Colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  retryText: { color: '#fff', fontFamily: Fonts.bodySemiBold, fontSize: 14 },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 20,
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: Radius.full,
    elevation: 8,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  fabText: { color: '#fff', fontFamily: Fonts.bodySemiBold, fontSize: 16, marginLeft: 8 },
});
