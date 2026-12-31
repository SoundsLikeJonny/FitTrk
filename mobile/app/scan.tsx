import React, { useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Pressable, ActivityIndicator, ScrollView, Image,
} from 'react-native';
import { TextInput } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useCreateFood } from '@/src/api/generated/api';
import { customFetchStream, getErrorMessage } from '@/src/api/customFetch';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';
import {
  EMPTY_SCAN_FORM,
  SCAN_NUMERIC_FIELDS,
  buildScanFormData,
  cutScanMessage,
  formFromScanResult,
  parseScanEvent,
  scanErrorMessage,
  scanFormPayload,
  validateScanForm,
} from '@/src/utils/scan';
import type { ScanFormState, ScanImagePart, ScanResult } from '@/src/utils/scan';

const toPart = (asset: ImagePicker.ImagePickerAsset): ScanImagePart => ({
  uri: asset.uri,
  name: asset.fileName ?? 'label.jpg',
  type: asset.mimeType ?? 'image/jpeg',
});

export default function ScanScreen() {
  const router = useRouter();
  const createMutation = useCreateFood();
  const abortRef = useRef<(() => void) | null>(null);

  const [image, setImage] = useState<ScanImagePart | null>(null);
  const [frontImage, setFrontImage] = useState<ScanImagePart | null>(null);
  const [scanning, setScanning] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [form, setForm] = useState<ScanFormState>(EMPTY_SCAN_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [messageSource, setMessageSource] = useState<'scan' | 'save' | null>(null);
  const [saving, setSaving] = useState(false);

  const resetScanState = () => {
    setResult(null);
    setForm(EMPTY_SCAN_FORM);
    setErrors({});
    setMessage(null);
    setMessageSource(null);
    setStreamText('');
    setProgress(0);
  };

  const applyLabel = (asset: ImagePicker.ImagePickerAsset) => {
    setImage(toPart(asset));
    resetScanState();
  };

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setMessage('Camera permission is required to photograph a label.');
      return;
    }
    const picked = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (picked.canceled) return;
    applyLabel(picked.assets[0]);
  };

  const chooseFromLibrary = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ quality: 0.7 });
    if (picked.canceled) return;
    applyLabel(picked.assets[0]);
  };

  const addFrontPhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setMessage('Camera permission is required to photograph the package front.');
      return;
    }
    const picked = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (picked.canceled) return;
    setFrontImage(toPart(picked.assets[0]));
  };

  const clearFront = () => setFrontImage(null);

  const scan = () => {
    if (!image || scanning) return;
    setScanning(true);
    setMessage(null);
    setMessageSource(null);
    setStreamText('');
    setProgress(0);
    setResult(null);
    setForm(EMPTY_SCAN_FORM);
    setErrors({});

    const handle = customFetchStream(
      '/api/scan-label',
      { method: 'POST', body: buildScanFormData(image, frontImage) },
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
              : scanErrorMessage(error.status, error.body),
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

  const scanAnother = () => {
    setImage(null);
    setFrontImage(null);
    resetScanState();
  };

  const save = async () => {
    const found = validateScanForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      await createMutation.mutateAsync({ data: scanFormPayload(form) });
      router.back();
    } catch (e) {
      setMessage(getErrorMessage(e, 'Failed to save food'));
      setMessageSource('save');
    } finally {
      setSaving(false);
    }
  };

  // A save failure keeps the edited form, so its retry must call save again. scan() would clear
  // result, form and errors and discard every edit.
  const retry = () => {
    if (messageSource === 'save') {
      void save();
      return;
    }
    if (image) scan();
    else scanAnother();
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
        <Text style={styles.headerTitle}>Scan Label</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {message && (
          <View style={styles.messageBox}>
            <Text style={styles.messageText}>{message}</Text>
            <Pressable
              onPress={retry}
              style={styles.retryButton}
              accessibilityRole="button"
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        )}

        {!image ? (
          <View style={styles.block}>
            <Pressable onPress={takePhoto} style={styles.primaryButton} accessibilityRole="button">
              <Ionicons name="camera-outline" size={20} color={Colors.light.background} />
              <Text style={styles.primaryButtonText}>Take photo</Text>
            </Pressable>
            <Pressable
              onPress={chooseFromLibrary}
              style={styles.secondaryButton}
              accessibilityRole="button"
            >
              <Ionicons name="images-outline" size={20} color={Colors.dark.foreground} />
              <Text style={styles.secondaryButtonText}>Choose from library</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.block}>
            <Image
              source={{ uri: image.uri }}
              style={styles.preview}
              resizeMode="contain"
              accessibilityLabel="Label preview"
            />

            {frontImage ? (
              <View style={styles.frontWrap}>
                <Image
                  source={{ uri: frontImage.uri }}
                  style={styles.preview}
                  resizeMode="contain"
                  accessibilityLabel="Front photo preview"
                />
                <Pressable
                  onPress={clearFront}
                  style={styles.clearButton}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear front photo"
                >
                  <Ionicons name="close" size={18} color={Colors.dark.foreground} />
                </Pressable>
              </View>
            ) : (
              <Pressable
                onPress={addFrontPhoto}
                style={styles.secondaryButton}
                accessibilityRole="button"
              >
                <Ionicons name="camera-outline" size={20} color={Colors.dark.foreground} />
                <Text style={styles.secondaryButtonText}>Add front photo (optional)</Text>
              </Pressable>
            )}

            {!result && (scanning || streamText !== '') && (
              <View style={styles.streamBlock}>
                <Text style={styles.streamText}>{streamText || 'Analyzing label...'}</Text>
                <Text style={styles.progressText}>Analyzing... {progress}%</Text>
                {scanning && (
                  <Pressable onPress={stop} style={styles.stopButton} accessibilityRole="button">
                    <Ionicons name="stop-circle-outline" size={20} color={Colors.dark.foreground} />
                    <Text style={styles.stopText}>Stop</Text>
                  </Pressable>
                )}
              </View>
            )}

            {!result && !scanning && (
              <Pressable onPress={scan} style={styles.primaryButton} accessibilityRole="button">
                <Ionicons name="cloud-upload-outline" size={20} color={Colors.light.background} />
                <Text style={styles.primaryButtonText}>Analyze label</Text>
              </Pressable>
            )}

            {result && (
              <View style={styles.formCard}>
                <Text style={styles.formTitle}>Review before you save</Text>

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
                  onPress={save}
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

                <Pressable onPress={scanAnother} style={styles.linkButton} accessibilityRole="button">
                  <Text style={styles.linkText}>Scan another</Text>
                </Pressable>
              </View>
            )}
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
  preview: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: Radius.lg,
    backgroundColor: Colors.dark.muted,
  },
  frontWrap: { position: 'relative' },
  clearButton: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.full,
    padding: Spacing.xs,
  },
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
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.dark.card,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    paddingVertical: 14,
    borderRadius: Radius.md,
    minHeight: 48,
  },
  secondaryButtonText: { color: Colors.dark.foreground, fontSize: 15, fontFamily: Fonts.bodyMedium },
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
  formCard: {
    backgroundColor: Colors.dark.card,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  formTitle: { fontSize: 16, fontFamily: Fonts.heading, color: Colors.dark.foreground },
  input: { backgroundColor: Colors.dark.card },
  errorText: { fontSize: 12, fontFamily: Fonts.body, color: Colors.destructive, marginBottom: Spacing.xs },
  disabledButton: { opacity: 0.6 },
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
