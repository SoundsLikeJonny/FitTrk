import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { TextInput } from 'react-native-paper';
import { getScanLabelUrl, useCreateFood } from '@/src/api/generated/api';
import { customFetchStream, getErrorMessage } from '@/src/api/customFetch';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';

type FormState = {
  name: string;
  servingSizeG: string;
  cal: string;
  proteinG: string;
  fatG: string;
  carbG: string;
  typicalG: string;
};

const EMPTY_FORM: FormState = {
  name: '',
  servingSizeG: '',
  cal: '',
  proteinG: '',
  fatG: '',
  carbG: '',
  typicalG: '',
};

const NUMERIC_FIELDS: { key: Exclude<keyof FormState, 'name'>; label: string }[] = [
  { key: 'servingSizeG', label: 'Serving size (g)' },
  { key: 'cal', label: 'Calories' },
  { key: 'proteinG', label: 'Protein (g)' },
  { key: 'fatG', label: 'Fat (g)' },
  { key: 'carbG', label: 'Carbs (g)' },
  { key: 'typicalG', label: 'Typical amount (g)' },
];

type ScanResult = {
  name?: unknown;
  servingSizeG?: unknown;
  cal?: unknown;
  proteinG?: unknown;
  fatG?: unknown;
  carbG?: unknown;
  typicalG?: unknown;
};

type StreamEvent = { status?: string; message?: string; result?: ScanResult | null };

function numberText(value: unknown, fallback: number): string {
  const n = typeof value === 'number' ? value : Number(value);
  return String(Number.isFinite(n) ? n : fallback);
}

// Mirrors formFromResult in app/scan/_components/scan-view.tsx:41-51, so both surfaces fill the
// same seven values from the same stream payload.
function formFromResult(result: ScanResult | null): FormState {
  return {
    name: typeof result?.name === 'string' ? result.name : '',
    servingSizeG: numberText(result?.servingSizeG, 100),
    cal: numberText(result?.cal, 0),
    proteinG: numberText(result?.proteinG, 0),
    fatG: numberText(result?.fatG, 0),
    carbG: numberText(result?.carbG, 0),
    typicalG: numberText(
      result?.typicalG,
      typeof result?.servingSizeG === 'number' ? result.servingSizeG : 100,
    ),
  };
}

// Mirrors validate in app/scan/_components/scan-view.tsx:53-62: an empty numeric field is an
// error, not a zero.
function validate(form: FormState): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.name.trim()) errors.name = 'Enter a name';
  for (const field of NUMERIC_FIELDS) {
    const raw = form[field.key].trim();
    const value = Number(raw);
    if (raw === '' || !Number.isFinite(value)) errors[field.key] = 'Enter a number';
    else if (value < 0) errors[field.key] = 'Must be zero or more';
  }
  return errors;
}

// A React Native file part is { uri, name, type }, not a Blob. FormData.append types the value
// as Blob, so the cast is the only way to carry the part to the multipart body.
function filePart(asset: ImagePicker.ImagePickerAsset, fallbackName: string): Blob {
  return {
    uri: asset.uri,
    name: asset.fileName ?? fallbackName,
    type: asset.mimeType ?? 'image/jpeg',
  } as unknown as Blob;
}

export default function ScanScreen() {
  const router = useRouter();
  const createFood = useCreateFood();
  const [label, setLabel] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [front, setFront] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const streamRef = useRef<{ abort: () => void } | null>(null);
  const mountedRef = useRef(true);

  // The stream outlives a screen that the user leaves mid-scan, so the cleanup aborts it and
  // stops every later state update.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamRef.current?.abort();
    };
  }, []);

  // A simulator with no camera rejects launchCameraAsync, and a fast second press rejects it too.
  // The press handler ignores the returned promise, so the catch is the only place that reports it.
  const pick = async (source: 'camera' | 'library', target: 'label' | 'front') => {
    try {
      const permission =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        if (!mountedRef.current) return;
        setMessage(
          source === 'camera'
            ? 'Camera permission is required to photograph a label'
            : 'Photo library permission is required to choose a label',
        );
        return;
      }
      const picked =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      if (!asset || !mountedRef.current) return;
      setMessage(null);
      if (target === 'front') {
        setFront(asset);
        return;
      }
      setLabel(asset);
      setFront(null);
      setResult(null);
      setForm(EMPTY_FORM);
      setErrors({});
      setProgress(0);
    } catch (e) {
      if (!mountedRef.current) return;
      setMessage(getErrorMessage(e, 'Could not open the camera'));
    }
  };

  const scan = () => {
    if (!label) return;
    // A second start would overwrite streamRef and leave the first stream running, so its
    // onDone would clear the new scan's flag.
    if (scanning) return;
    setScanning(true);
    setProgress(0);
    setMessage(null);
    const body = new FormData();
    body.append('image', filePart(label, 'label.jpg'));
    if (front) body.append('frontImage', filePart(front, 'front.jpg'));
    // No content type header is set: a manual value drops the multipart boundary that FormData
    // built.
    streamRef.current = customFetchStream(getScanLabelUrl(), { method: 'POST', body }, {
      onEvent: (data) => {
        if (!mountedRef.current) return;
        let parsed: StreamEvent | null = null;
        try {
          parsed = JSON.parse(data) as StreamEvent;
        } catch {
          return;
        }
        if (parsed?.status === 'processing') {
          setProgress((p) => Math.min(p + 5, 95));
        } else if (parsed?.status === 'completed') {
          setResult(parsed.result ?? null);
          setForm(formFromResult(parsed.result ?? null));
          setErrors({});
          setScanning(false);
          setProgress(100);
        } else if (parsed?.status === 'error') {
          setMessage(parsed.message ?? 'Scan failed');
          setScanning(false);
        }
      },
      onError: (error) => {
        if (!mountedRef.current) return;
        setMessage(getErrorMessage(error, 'Scan failed'));
        setScanning(false);
      },
      onDone: () => {
        if (!mountedRef.current) return;
        setScanning(false);
      },
    });
  };

  const save = async () => {
    if (saving) return;
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    setMessage(null);
    try {
      await createFood.mutateAsync({
        data: {
          name: form.name.trim(),
          amountG: Number(form.servingSizeG),
          cal: Number(form.cal),
          proteinG: Number(form.proteinG),
          fatG: Number(form.fatG),
          carbG: Number(form.carbG),
          typicalG: Number(form.typicalG),
        },
      });
      if (!mountedRef.current) return;
      // No success message: the screen pops in this tick, so the foods list is the confirmation.
      router.back();
    } catch (e) {
      if (!mountedRef.current) return;
      setMessage(getErrorMessage(e, 'Failed to add food'));
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const scanAnother = () => {
    setLabel(null);
    setFront(null);
    setResult(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setProgress(0);
    setMessage(null);
  };

  const field = (labelText: string, key: keyof FormState, numeric = true) => (
    <View style={styles.fieldBlock}>
      <TextInput
        label={labelText}
        value={form[key]}
        onChangeText={(value) => {
          setForm((prev) => ({ ...prev, [key]: value }));
          setErrors((prev) => ({ ...prev, [key]: '' }));
        }}
        keyboardType={numeric ? 'numbers-and-punctuation' : 'default'}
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
      {errors[key] ? <Text style={styles.fieldError}>{errors[key]}</Text> : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.backButton} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={Colors.dark.foreground} />
        </Pressable>
        <Text style={styles.headerTitle}>Scan Label</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {message ? <Text style={styles.message}>{message}</Text> : null}

        {!label ? (
          <View style={styles.stack}>
            <Pressable style={styles.captureButton} onPress={() => pick('camera', 'label')}>
              <Ionicons name="camera-outline" size={40} color={Colors.dark.mutedForeground} />
              <Text style={styles.captureText}>Take photo of the label</Text>
            </Pressable>
            <Pressable style={styles.secondaryButton} onPress={() => pick('library', 'label')}>
              <Ionicons name="images-outline" size={18} color={Colors.dark.mutedForeground} />
              <Text style={styles.secondaryText}>Choose from library</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.stack}>
            <Image
              source={{ uri: label.uri }}
              style={styles.preview}
              resizeMode="contain"
              accessibilityLabel="Label preview"
            />

            {!result ? (
              <View style={styles.stack}>
                {front ? (
                  <View style={styles.frontWrap}>
                    <Image
                      source={{ uri: front.uri }}
                      style={styles.preview}
                      resizeMode="contain"
                      accessibilityLabel="Front photo preview"
                    />
                    <Pressable
                      style={styles.clearFront}
                      onPress={() => setFront(null)}
                      hitSlop={8}
                      accessibilityLabel="Clear front photo"
                    >
                      <Ionicons name="close" size={16} color={Colors.dark.mutedForeground} />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable style={styles.secondaryButton} onPress={() => pick('camera', 'front')}>
                    <Ionicons name="camera-outline" size={18} color={Colors.dark.mutedForeground} />
                    <Text style={styles.secondaryText}>Add front photo (optional)</Text>
                  </Pressable>
                )}

                <Pressable
                  style={[styles.primaryButton, scanning && styles.buttonDisabled]}
                  onPress={scan}
                  disabled={scanning}
                >
                  {scanning ? (
                    <>
                      <ActivityIndicator size="small" color={Colors.light.background} />
                      <Text style={styles.primaryText}>Analyzing... {progress}%</Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name="cloud-upload-outline" size={18} color={Colors.light.background} />
                      <Text style={styles.primaryText}>Analyze Label</Text>
                    </>
                  )}
                </Pressable>
              </View>
            ) : (
              <View style={styles.reviewCard}>
                <Text style={styles.reviewTitle}>Review before you add</Text>
                {field('Name', 'name', false)}
                {NUMERIC_FIELDS.map((item) => (
                  <View key={item.key}>{field(item.label, item.key)}</View>
                ))}
                <Pressable
                  style={[styles.primaryButton, saving && styles.buttonDisabled]}
                  onPress={save}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color={Colors.light.background} />
                  ) : (
                    <Ionicons name="checkmark" size={18} color={Colors.light.background} />
                  )}
                  <Text style={styles.primaryText}>Add to Food Database</Text>
                </Pressable>
                <Pressable onPress={scanAnother} hitSlop={8}>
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
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.sm,
  },
  headerTitle: { fontSize: 22, fontFamily: Fonts.display, color: Colors.dark.foreground },
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xxl },
  stack: { gap: Spacing.md },
  message: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.destructive,
    marginBottom: Spacing.md,
  },
  captureButton: {
    aspectRatio: 4 / 3,
    borderRadius: Radius.lg,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: Colors.dark.border,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  captureText: { fontFamily: Fonts.body, fontSize: 14, color: Colors.dark.mutedForeground },
  secondaryButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: Colors.dark.border,
  },
  secondaryText: { fontFamily: Fonts.body, fontSize: 14, color: Colors.dark.mutedForeground },
  preview: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: Radius.lg,
    backgroundColor: Colors.dark.muted,
  },
  frontWrap: { position: 'relative' },
  clearFront: {
    position: 'absolute',
    top: Spacing.sm,
    right: Spacing.sm,
    padding: Spacing.xs,
    borderRadius: Radius.full,
    backgroundColor: Colors.dark.card,
  },
  primaryButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
  },
  buttonDisabled: { opacity: 0.5 },
  primaryText: { fontFamily: Fonts.bodySemiBold, fontSize: 16, color: Colors.light.background },
  reviewCard: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  reviewTitle: { fontFamily: Fonts.heading, fontSize: 16, color: Colors.dark.foreground },
  fieldBlock: { gap: Spacing.xs },
  input: { backgroundColor: Colors.dark.card },
  fieldError: { fontFamily: Fonts.body, fontSize: 12, color: Colors.destructive },
  linkText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.dark.mutedForeground,
    textAlign: 'center',
    paddingVertical: Spacing.sm,
  },
});
