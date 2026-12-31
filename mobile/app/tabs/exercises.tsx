import React, { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, Pressable,
  ActivityIndicator, Modal, KeyboardAvoidingView, Platform,
  ScrollView, Alert,
} from 'react-native';
import { TextInput } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useListExercises, useCreateExercise, useUpdateExercise, useDeleteExercise, useGetPartner,
} from '@/src/api/generated/api';
import { getErrorMessage } from '@/src/api/customFetch';
import type { Exercise } from '@/src/api/generated/schemas';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';
import {
  BODY_PARTS, CATEGORIES, WEIGHT_TYPES,
  badgeLabel, emptyForm, exerciseToForm, isEditable, toPayload,
} from '@/src/utils/exerciseForm';
import type { ExerciseForm } from '@/src/utils/exerciseForm';

export default function ExercisesScreen() {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const { data: exercises, isLoading, refetch } = useListExercises();
  const { data: partnerData } = useGetPartner();
  const partnership = partnerData?.partnership ?? null;
  const createMutation = useCreateExercise();
  const updateMutation = useUpdateExercise();
  const deleteMutation = useDeleteExercise();

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Exercise | null>(null);
  const [form, setForm] = useState<ExerciseForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch]),
  );

  const setField = (key: keyof ExerciseForm) => (value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const notify = (msg: string) => {
    if (Platform.OS === 'web') alert(msg);
    else Alert.alert(msg);
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (exercises ?? []).filter(
      (item) =>
        (filter === '' || item.bodyPart === filter) &&
        (query === '' || item.name.toLowerCase().includes(query)),
    );
  }, [exercises, search, filter]);

  const handleSave = async () => {
    if (!form.name.trim()) {
      notify('Name required');
      return;
    }
    setSaving(true);
    try {
      const data = toPayload(form);
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, data });
      } else {
        await createMutation.mutateAsync({ data });
      }
      setOpen(false);
      refetch();
    } catch (e) {
      notify(getErrorMessage(e, 'Failed to save exercise'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: Exercise) => {
    const doDelete = async () => {
      setDeletingId(item.id);
      try {
        await deleteMutation.mutateAsync({ id: item.id });
        refetch();
      } catch (e) {
        notify(getErrorMessage(e, 'Failed to delete exercise'));
      } finally {
        setDeletingId(null);
      }
    };
    Alert.alert('Delete Exercise', `Delete "${item.name}" from the database?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: doDelete },
    ]);
  };

  const openAdd = () => {
    setEditing(null);
    setForm(emptyForm);
    setOpen(true);
  };

  const openEdit = (item: Exercise) => {
    setEditing(item);
    setForm(exerciseToForm(item));
    setOpen(true);
  };

  const close = () => {
    if (saving) return;
    setOpen(false);
  };

  const renderExercise = ({ item }: { item: Exercise }) => {
    return (
      <View style={styles.card}>
        <View style={styles.cardInfo}>
          <View style={styles.cardNameRow}>
            <Text style={styles.cardName} numberOfLines={1}>{item.name}</Text>
            <View style={styles.badge}>
              <Text style={[styles.badgeText, item.owner === 'mine' ? styles.badgeTextMine : styles.badgeTextOther]}>
                {badgeLabel(item.owner)}
              </Text>
            </View>
          </View>
          <Text style={styles.cardMeta}>
            {item.bodyPart} · {item.category} · {item.weightType} · {item.defaultSets}×{item.defaultReps} · {item.restSeconds}s rest
          </Text>
        </View>
        {/* An allowlist, not a `!== 'partner'` deny, because `owner` is optional in the generated type. */}
        {isEditable(item.owner, partnership) && (
          <>
            <Pressable
              onPress={() => openEdit(item)}
              hitSlop={8}
              style={styles.iconButton}
              disabled={deletingId === item.id}
            >
              <Ionicons name="pencil" size={18} color={Colors.dark.mutedForeground} />
            </Pressable>
            <Pressable onPress={() => handleDelete(item)} hitSlop={8} style={styles.iconButton}>
              {deletingId === item.id ? (
                <ActivityIndicator size="small" color={Colors.destructive} />
              ) : (
                <Ionicons name="trash-outline" size={18} color={Colors.destructive} />
              )}
            </Pressable>
          </>
        )}
      </View>
    );
  };

  const field = (label: string, key: keyof ExerciseForm, numeric = true) => (
    <TextInput
      label={label}
      value={form[key]}
      onChangeText={setField(key)}
      keyboardType={numeric ? 'numeric' : 'default'}
      mode="outlined"
      style={styles.input}
      textColor={Colors.dark.foreground}
      outlineColor={Colors.dark.border}
      activeOutlineColor={Colors.primary}
      theme={{
        colors: {
          onSurfaceVariant: Colors.dark.mutedForeground,
          background: Colors.dark.card,
        },
      }}
    />
  );

  const select = (
    label: string,
    key: 'bodyPart' | 'category' | 'weightType',
    options: readonly string[],
  ) => (
    <View style={styles.selectBlock}>
      <Text style={styles.selectLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((option) => {
          const active = form[key] === option;
          return (
            <Pressable
              key={option}
              onPress={() => setField(key)(option)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{option}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Exercises</Text>
        <Pressable
          style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
          onPress={openAdd}
          hitSlop={8}
        >
          <Ionicons name="add" size={22} color={Colors.light.background} />
          <Text style={styles.addButtonText}>Add</Text>
        </Pressable>
      </View>

      <View style={styles.searchContainer}>
        <TextInput
          placeholder="Search exercises"
          value={search}
          onChangeText={setSearch}
          mode="outlined"
          style={styles.searchInput}
          textColor={Colors.dark.foreground}
          outlineColor={Colors.dark.border}
          activeOutlineColor={Colors.primary}
          left={<TextInput.Icon icon="magnify" color={Colors.dark.mutedForeground} />}
          placeholderTextColor={Colors.dark.mutedForeground}
          theme={{
            colors: {
              onSurfaceVariant: Colors.dark.mutedForeground,
              background: Colors.dark.card,
            },
          }}
        />
      </View>

      <View style={styles.filterRow}>
        <Pressable
          onPress={() => setFilter('')}
          style={[styles.chip, filter === '' && styles.chipActive]}
        >
          <Text style={[styles.chipText, filter === '' && styles.chipTextActive]}>All</Text>
        </Pressable>
        {BODY_PARTS.map((part) => {
          const active = filter === part;
          return (
            <Pressable
              key={part}
              onPress={() => setFilter(part)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{part}</Text>
            </Pressable>
          );
        })}
      </View>

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderExercise}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No exercises found</Text>
            </View>
          }
        />
      )}

      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={close}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={close} />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
              <ScrollView keyboardShouldPersistTaps="handled">
                <View style={styles.modalHandle} />
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>{editing ? 'Edit Exercise' : 'Add Exercise'}</Text>
                  <Pressable onPress={close} hitSlop={8}>
                    <Ionicons name="close" size={24} color={Colors.dark.mutedForeground} />
                  </Pressable>
                </View>

                {field('Name', 'name', false)}
                {select('Muscle Group', 'bodyPart', BODY_PARTS)}
                {select('Category', 'category', CATEGORIES)}
                {select('Weight Type', 'weightType', WEIGHT_TYPES)}
                <View style={styles.fieldRow}>
                  <View style={styles.fieldThird}>{field('Default Sets', 'defaultSets')}</View>
                  <View style={styles.fieldThird}>{field('Default Reps', 'defaultReps')}</View>
                  <View style={styles.fieldThird}>{field('Rest (sec)', 'restSeconds')}</View>
                </View>
                <Text style={styles.fieldHelper}>
                  Default sets &amp; reps pre-fill when this exercise is added to a workout.
                </Text>

                <Pressable
                  style={[styles.saveButton, saving && styles.disabledButton]}
                  onPress={handleSave}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color={Colors.light.background} />
                  ) : (
                    <Text style={styles.saveButtonText}>
                      {editing ? 'Save Changes' : 'Add to Database'}
                    </Text>
                  )}
                </Pressable>
              </ScrollView>
            </Pressable>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.dark.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: Fonts.display,
    color: Colors.dark.foreground,
    letterSpacing: -0.5,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.md,
    gap: 4,
  },
  addButtonText: {
    color: Colors.light.background,
    fontSize: 14,
    fontFamily: Fonts.bodySemiBold,
    fontWeight: '600',
  },
  pressed: { opacity: 0.8 },
  searchContainer: { paddingHorizontal: Spacing.md, marginBottom: Spacing.sm },
  searchInput: { backgroundColor: Colors.dark.card },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
  },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContent: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xxl },
  card: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardInfo: { flex: 1 },
  cardNameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  cardName: {
    fontSize: 16,
    fontFamily: Fonts.bodyMedium,
    color: Colors.dark.foreground,
    flexShrink: 1,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.full,
    backgroundColor: Colors.dark.muted,
  },
  badgeText: { fontSize: 10, fontFamily: Fonts.bodyMedium },
  badgeTextOther: { color: Colors.dark.mutedForeground },
  badgeTextMine: { color: Colors.primary },
  cardMeta: {
    fontSize: 13,
    fontFamily: Fonts.mono,
    color: Colors.dark.mutedForeground,
    marginTop: 4,
  },
  iconButton: { padding: 8 },
  emptyContainer: { alignItems: 'center', paddingVertical: Spacing.xxl },
  emptyText: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.mutedForeground },
  chip: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    backgroundColor: Colors.dark.muted,
  },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: {
    fontSize: 12,
    fontFamily: Fonts.bodyMedium,
    color: Colors.dark.mutedForeground,
    textTransform: 'capitalize',
  },
  chipTextActive: { color: Colors.light.background },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  selectBlock: { marginBottom: Spacing.sm },
  selectLabel: {
    fontSize: 12,
    fontFamily: Fonts.bodyMedium,
    color: Colors.dark.mutedForeground,
    marginBottom: Spacing.xs,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: { backgroundColor: Colors.dark.background, opacity: 0.9 },
  modalContent: {
    backgroundColor: Colors.dark.card,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
    maxHeight: '85%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    backgroundColor: Colors.dark.muted,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: Spacing.lg,
    marginTop: Spacing.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  modalTitle: { fontSize: 20, fontFamily: Fonts.heading, color: Colors.dark.foreground },
  input: { backgroundColor: Colors.dark.card, marginBottom: Spacing.sm },
  fieldRow: { flexDirection: 'row', gap: Spacing.sm },
  fieldThird: { flex: 1 },
  fieldHelper: {
    fontSize: 12,
    fontFamily: Fonts.body,
    color: Colors.dark.mutedForeground,
    marginTop: -Spacing.xs,
    marginBottom: Spacing.sm,
  },
  saveButton: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: Radius.md,
    alignItems: 'center',
    marginTop: Spacing.sm,
    minHeight: 48,
    justifyContent: 'center',
  },
  disabledButton: { opacity: 0.6 },
  saveButtonText: {
    color: Colors.light.background,
    fontSize: 16,
    fontFamily: Fonts.bodySemiBold,
    fontWeight: '600',
  },
});
