import React, { useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Pressable, ActivityIndicator, ScrollView,
} from 'react-native';
import { TextInput } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCreateFood } from '@/src/api/generated/api';
import { ApiError, customFetchStream, getErrorMessage } from '@/src/api/customFetch';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';
import {
  EMPTY_SCAN_FORM,
  SCAN_NUMERIC_FIELDS,
  cutScanMessage,
  formFromScanResult,
  parseScanEvent,
  scanErrorMessage,
  scanFormPayload,
  validateScanForm,
} from '@/src/utils/scan';
import type { ScanFormState, ScanResult } from '@/src/utils/scan';

const MAX_DESCRIPTION_CHARS = 300;
const TOO_LONG = 'That description is too long. Shorten it and try again.';

type DuplicateFood = { id: string; name: string };

// The route refuses a body over 8 KB before it reads the description, so the field text is not the
// cause. Every other status takes the shared scan line.
const describeErrorMessage = (status: number, body: unknown): string =>
  status === 413 ? TOO_LONG : scanErrorMessage(status, body);

export default function DescribeScreen() {
  const router = useRouter();
  const createMutation = useCreateFood();
  const abortRef = useRef<(() => void) | null>(null);

  const [description, setDescription] = useState('');
  const [scanning, setScanning] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [form, setForm] = useState<ScanFormState>(EMPTY_SCAN_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [messageSource, setMessageSource] = useState<'analyse' | 'save' | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateFood[]>([]);
  const [saving, setSaving] = useState(false);

  const resetScanState = () => {
    setResult(null);
    setForm(EMPTY_SCAN_FORM);
    setErrors({});
    setMessage(null);
    setMessageSource(null);
    setDuplicates([]);
    setStreamText('');
    setProgress(0);
  };

  const analyse = () => {
    const trimmed = description.trim();
    if (!trimmed || scanning) return;
    setScanning(true);
    setMessage(null);
    setMessageSource(null);
    setStreamText('');
    setProgress(0);
    setResult(null);
    setForm(EMPTY_SCAN_FORM);
    setErrors({});

    const handle = customFetchStream(
      '/api/analyse-description',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: trimmed }),
      },
      {
        onEvent: (data) => {
          const event = parseScanEvent(data);
          if (event.status === 'processing') {
            setStreamText(event.message);
            setProgress((previous) => Math.min(previous + 5, 95));
            return;
          }
          if (event.status === 'completed') {
            setResult(event.result);
            setForm(formFromScanResult(event.result));
            setErrors({});
            setProgress(100);
            setScanning(false);
            abortRef.current = null;
            return;
          }
          if (event.status === 'error') {
            setMessage(cutScanMessage(event.message));
            setScanning(false);
            abortRef.current = null;
          }
        },
        onError: (error) => {
          setMessage(
            error.status === 0
              ? getErrorMessage(error, 'Could not reach the server.')
              : describeErrorMessage(error.status, error.body),
          );
          setScanning(false);
          abortRef.current = null;
        },
        onDone: () => {
          setScanning(false);
          abortRef.current = null;
        },
      },
    );
    abortRef.current = handle.abort;
  };

  const stop = () => {
    abortRef.current?.();
    abortRef.current = null;
    setScanning(false);
  };

  const describeAnother = () => {
    setDescription('');
    resetScanState();
  };

  const save = async (force = false) => {
    const found = validateScanForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      const data = force ? { ...scanFormPayload(form), force: true } : scanFormPayload(form);
      await createMutation.mutateAsync({ data });
      router.back();
    } catch (e) {
      // POST /api/foods answers 409 with the rows that hold the name. The screen offers Add
      // anyway, which repeats the save with force true.
      if (e instanceof ApiError && e.status === 409) {
        const body = e.body as { foods?: DuplicateFood[] };
        setDuplicates(body?.foods ?? []);
      } else {
        setMessage(getErrorMessage(e, 'Failed to save food'));
        setMessageSource('save');
      }
    } finally {
      setSaving(false);
    }
  };

  // A save failure keeps the edited form, so its retry must call save again. analyse() would clear
  // result, form and errors and discard every edit.
  const retry = () => {
    if (messageSource === 'save') {
      void save();
      return;
    }
    if (description.trim()) analyse();
    else describeAnother();
  };

  const setField = (key: keyof ScanFormState) => (value: string) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    setErrors((previous) => ({ ...previous, [key]: '' }));
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.dark.foreground} />
        </Pressable>
        <Text style={styles.headerTitle}>Describe a Food</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {message && (
          <View style={styles.messageBox}>
            <Text style={styles.messageText}>{message}</Text>
            <Pressable onPress={retry} style={styles.retryButton} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        )}

        {!result && (
          <View style={styles.block}>
            <TextInput
              label="Food description"
              value={description}
              onChangeText={(value) => setDescription(value.slice(0, MAX_DESCRIPTION_CHARS))}
              maxLength={MAX_DESCRIPTION_CHARS}
              multiline
              numberOfLines={4}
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
            <Text style={styles.counterText}>{description.length}/300</Text>

            {scanning && (
              <View style={styles.streamBlock}>
                <Text style={styles.streamText}>{streamText || 'Analyzing description...'}</Text>
                <Text style={styles.progressText}>Analyzing... {progress}%</Text>
                <Pressable onPress={stop} style={styles.stopButton} accessibilityRole="button">
                  <Ionicons name="stop-circle-outline" size={20} color={Colors.dark.foreground} />
                  <Text style={styles.stopText}>Stop</Text>
                </Pressable>
              </View>
            )}

            {!scanning && (
              <Pressable onPress={analyse} style={styles.primaryButton} accessibilityRole="button">
                <Ionicons name="sparkles-outline" size={20} color={Colors.light.background} />
                <Text style={styles.primaryButtonText}>Analyse</Text>
              </Pressable>
            )}
          </View>
        )}

        {result && (
          <View style={styles.formCard}>
            <Text style={styles.formTitle}>Review before you add</Text>

            <TextInput
              label="Name"
              value={form.name}
              onChangeText={setField('name')}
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
            {errors.name ? <Text style={styles.errorText}>{errors.name}</Text> : null}

            {SCAN_NUMERIC_FIELDS.map((field) => (
              <View key={field.key}>
                <TextInput
                  label={field.label}
                  value={form[field.key]}
                  onChangeText={setField(field.key)}
                  keyboardType="numeric"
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
                {errors[field.key] ? (
                  <Text style={styles.errorText}>{errors[field.key]}</Text>
                ) : null}
              </View>
            ))}

            <Pressable
              onPress={() => { void save(); }}
              style={[styles.primaryButton, saving && styles.disabledButton]}
              disabled={saving}
              accessibilityRole="button"
            >
              {saving ? (
                <ActivityIndicator color={Colors.light.background} />
              ) : (
                <Text style={styles.primaryButtonText}>Save food</Text>
              )}
            </Pressable>

            {duplicates.length > 0 && (
              <View style={styles.duplicateBlock}>
                <Text style={styles.duplicateText}>A food with this name already exists.</Text>
                {duplicates.map((food) => (
                  <Text key={food.id} style={styles.duplicateName}>{food.name}</Text>
                ))}
                <Pressable
                  onPress={() => { void save(true); }}
                  style={styles.secondaryButton}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryButtonText}>Add anyway</Text>
                </Pressable>
              </View>
            )}

            <Pressable onPress={describeAnother} style={styles.linkButton} accessibilityRole="button">
              <Text style={styles.linkText}>Describe another</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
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
    paddingVertical: Spacing.sm,
  },
  backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 20, fontFamily: Fonts.heading, color: Colors.dark.foreground },
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xxl },
  block: { gap: Spacing.sm },
  input: { backgroundColor: Colors.dark.card },
  counterText: { fontSize: 12, fontFamily: Fonts.mono, color: Colors.dark.mutedForeground },
  streamBlock: {
    backgroundColor: Colors.dark.card,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  streamText: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.foreground },
  progressText: { fontSize: 12, fontFamily: Fonts.mono, color: Colors.dark.mutedForeground },
  stopButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    paddingVertical: 12,
    borderRadius: Radius.md,
    minHeight: 44,
  },
  stopText: { color: Colors.dark.foreground, fontSize: 15, fontFamily: Fonts.bodyMedium },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: Radius.md,
    minHeight: 48,
  },
  primaryButtonText: { color: Colors.light.background, fontSize: 16, fontFamily: Fonts.bodySemiBold },
  formCard: {
    backgroundColor: Colors.dark.card,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  formTitle: { fontSize: 16, fontFamily: Fonts.heading, color: Colors.dark.foreground },
  errorText: { fontSize: 12, fontFamily: Fonts.body, color: Colors.destructive, marginBottom: Spacing.xs },
  disabledButton: { opacity: 0.6 },
  duplicateBlock: {
    borderWidth: 1,
    borderColor: Colors.dark.border,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  duplicateText: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.mutedForeground },
  duplicateName: { fontSize: 14, fontFamily: Fonts.bodyMedium, color: Colors.dark.foreground },
  secondaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.dark.border,
    paddingVertical: 12,
    borderRadius: Radius.md,
    minHeight: 44,
  },
  secondaryButtonText: { color: Colors.dark.foreground, fontSize: 15, fontFamily: Fonts.bodyMedium },
  linkButton: { alignItems: 'center', paddingVertical: Spacing.sm },
  linkText: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.mutedForeground },
  messageBox: {
    backgroundColor: Colors.dark.card,
    borderWidth: 1,
    borderColor: Colors.destructive,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  messageText: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.foreground },
  retryButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.sm,
    backgroundColor: Colors.dark.muted,
  },
  retryText: { fontSize: 14, fontFamily: Fonts.bodySemiBold, color: Colors.dark.foreground },
});
