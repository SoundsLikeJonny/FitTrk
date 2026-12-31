import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Pressable, ActivityIndicator, Modal,
  KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { TextInput } from 'react-native-paper';
import { useUpdateFoodEntry } from '@/src/api/generated/api';
import { getErrorMessage } from '@/src/api/customFetch';
import type { FoodEntry } from '@/src/api/generated/schemas';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';
import { calcEntryMacros } from '@/src/utils/macros';
import { MACROS } from '@/src/types';

type EditEntrySheetProps = {
  entry: FoodEntry | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
};

export function EditEntrySheet({ entry, onClose, onSaved }: EditEntrySheetProps) {
  const updateMutation = useUpdateFoodEntry();
  const [multiplierInput, setMultiplierInput] = useState('');
  const [gramsInput, setGramsInput] = useState('');
  // The entry the sheet shows right now. A save resolves after the user can already have closed
  // the sheet and opened another one, so the resolve path compares against this, not the closure.
  const entryIdRef = useRef<string | null>(null);

  // The sheet stays mounted while the list changes, so the fields refill when the tapped entry
  // changes. Empty strings are the initial state: a value computed at mount would differ
  // between the server render and the client render.
  useEffect(() => {
    entryIdRef.current = entry?.id ?? null;
    if (!entry) return;
    setMultiplierInput(String(entry.multiplier ?? 1));
    setGramsInput(String(entry.amountG ?? entry.food?.typicalG));
  }, [entry]);

  // Same fallbacks as the web sheet at app/(app)/today/_components/today-view.tsx:100-101, so
  // both surfaces save the same numbers for the same input.
  const preview = useMemo(() => {
    if (!entry) return null;
    const multiplier = parseFloat(multiplierInput) || 1;
    const grams = parseFloat(gramsInput) || (entry.food?.typicalG ?? 100);
    return calcEntryMacros({ ...entry, multiplier, amountG: grams });
  }, [entry, multiplierInput, gramsInput]);

  const handleSave = async () => {
    if (!entry || updateMutation.isPending) return;
    const savedId = entry.id;
    const multiplier = parseFloat(multiplierInput) || 1;
    const grams = parseFloat(gramsInput) || (entry.food?.typicalG ?? 100);
    try {
      await updateMutation.mutateAsync({ id: savedId, data: { multiplier, amountG: grams } });
      // The list must hold the saved values before the sheet closes, so a reopen reads them.
      await onSaved();
      // A Cancel during the save clears `entry`. Close only when the sheet still shows this
      // entry, so a late resolve does not shut a sheet the user opened for a different entry.
      if (entryIdRef.current === savedId) onClose();
    } catch (e) {
      const message = getErrorMessage(e);
      if (Platform.OS === 'web') alert(message);
      else Alert.alert('Error', message);
    }
  };

  return (
    <Modal visible={!!entry} transparent animationType="slide" onRequestClose={onClose}>
      {/* Both pressables are non-accessible: an accessible ancestor groups its children into one
          element, which would hide the fields, Save and Cancel from a screen reader. */}
      <Pressable style={styles.overlay} onPress={onClose} accessible={false}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()} accessible={false}>
            <View style={styles.handle} />
            <Text style={styles.title} numberOfLines={1}>{entry?.food?.name ?? 'Food'}</Text>
            <Text style={styles.serving}>{entry?.food?.amountG ?? 0}g per serving</Text>

            <TextInput
              label="Multiplier"
              value={multiplierInput}
              onChangeText={setMultiplierInput}
              keyboardType="numeric"
              mode="outlined"
              accessibilityLabel="Multiplier"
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

            <TextInput
              label="Grams"
              value={gramsInput}
              onChangeText={setGramsInput}
              keyboardType="numeric"
              mode="outlined"
              accessibilityLabel="Grams"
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

            {preview && (
              <View style={styles.previewRow}>
                {MACROS.map((m) => (
                  <View key={m.key} style={styles.previewItem}>
                    <Text style={[styles.previewValue, { color: m.color }]}>{preview[m.key]}</Text>
                    <Text style={styles.previewLabel}>{m.label}</Text>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.actions}>
              <Pressable style={styles.cancelButton} onPress={onClose}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.saveButton, updateMutation.isPending && styles.disabledButton]}
                onPress={handleSave}
                disabled={updateMutation.isPending}
                accessibilityRole="button"
                accessibilityLabel="Save"
              >
                {updateMutation.isPending ? (
                  <ActivityIndicator color={Colors.dark.foreground} />
                ) : (
                  <Text style={styles.saveText}>Save</Text>
                )}
              </Pressable>
            </View>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: Colors.dark.background,
  },
  sheet: {
    backgroundColor: Colors.dark.card,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  handle: {
    width: 40,
    height: 4,
    backgroundColor: Colors.dark.muted,
    borderRadius: Radius.full,
    alignSelf: 'center',
    marginBottom: Spacing.lg,
  },
  title: { fontSize: 20, fontFamily: Fonts.heading, color: Colors.dark.foreground },
  serving: {
    fontSize: 14,
    fontFamily: Fonts.body,
    color: Colors.dark.mutedForeground,
    marginTop: 4,
    marginBottom: Spacing.md,
  },
  input: { backgroundColor: Colors.dark.card, marginBottom: Spacing.md },
  previewRow: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: Spacing.lg },
  previewItem: { alignItems: 'center' },
  previewValue: { fontSize: 20, fontFamily: Fonts.monoBold },
  previewLabel: {
    fontSize: 12,
    fontFamily: Fonts.body,
    color: Colors.dark.mutedForeground,
    marginTop: 2,
  },
  actions: { flexDirection: 'row', gap: Spacing.sm },
  cancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  cancelText: { fontSize: 16, fontFamily: Fonts.bodySemiBold, color: Colors.dark.foreground },
  saveButton: {
    flex: 1,
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  disabledButton: { opacity: 0.6 },
  saveText: { fontSize: 16, fontFamily: Fonts.bodySemiBold, color: Colors.dark.foreground },
});
