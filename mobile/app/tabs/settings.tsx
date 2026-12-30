import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, Switch,
  ActivityIndicator, Alert, Platform, KeyboardAvoidingView,
} from 'react-native';
import { TextInput, SegmentedButtons } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import {
  useGetSettings, useUpdateSettings, useGetMobileAuthMe,
  useGetPartner, useInvitePartner, useAcceptPartnerInvite,
  useDeclinePartnerInvite, useUpdatePartnerPermissions,
} from '@/src/api/generated/api';
import { getErrorMessage } from '@/src/api/customFetch';
import { useAuth } from '@/src/contexts/AuthContext';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';
import { isSex, DEFAULT_SEX } from '@/src/utils/macros';
import type { UserSettings } from '@/src/api/generated/schemas';

export default function SettingsScreen() {
  const { user, logout } = useAuth();
  const { data: settings, isLoading, refetch } = useGetSettings();
  const updateMutation = useUpdateSettings();

  const partnerQuery = useGetPartner();
  const { refetch: refetchPartner } = partnerQuery;
  const inviteMutation = useInvitePartner();
  const acceptMutation = useAcceptPartnerInvite();
  const declineMutation = useDeclinePartnerInvite();
  const permissionsMutation = useUpdatePartnerPermissions();

  const [mode, setMode] = useState('cut');
  const [sex, setSex] = useState<'male' | 'female'>(DEFAULT_SEX);
  const [weightLb, setWeightLb] = useState('');
  const [cutDeficit, setCutDeficit] = useState('');
  const [bulkSurplus, setBulkSurplus] = useState('');
  const [calMultiplier, setCalMultiplier] = useState('');
  const [proteinMultiplier, setProteinMultiplier] = useState('');
  const [proteinMinMultiplier, setProteinMinMultiplier] = useState('');
  const [fatMinMultiplier, setFatMinMultiplier] = useState('');
  const [restTimerDefault, setRestTimerDefault] = useState('');
  const [saving, setSaving] = useState(false);
  const [partnerEmail, setPartnerEmail] = useState('');
  const [partnerBusy, setPartnerBusy] = useState(false);
  // Holds the alert to one per failed read: react-query keeps `isError` true across renders.
  const partnerErrorShown = useRef(false);

  useFocusEffect(
    useCallback(() => {
      refetch();
      // A tab screen stays mounted, so a mount-only read would never show a new incoming invite.
      refetchPartner();
    }, [refetch, refetchPartner]),
  );

  useEffect(() => {
    if (settings) {
      setMode(settings?.mode ?? 'cut');
      setSex(isSex(settings?.sex) ? settings.sex : DEFAULT_SEX);
      setWeightLb(String(settings?.weightLb ?? 150));
      setCutDeficit(String(settings?.cutDeficit ?? 500));
      setBulkSurplus(String(settings?.bulkSurplus ?? 300));
      setCalMultiplier(String(settings?.calMultiplier ?? 15));
      setProteinMultiplier(String(settings?.proteinMultiplier ?? 1));
      setProteinMinMultiplier(String(settings?.proteinMinMultiplier ?? 0.8));
      setFatMinMultiplier(String(settings?.fatMinMultiplier ?? 0.3));
      setRestTimerDefault(String(settings?.restTimerDefault ?? 90));
    }
  }, [settings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateMutation.mutateAsync({
        data: {
          mode,
          // Only sent once the row has loaded: a failed GET leaves `settings` undefined and the
          // form seeded with DEFAULT_SEX, so an unconditional `sex` would overwrite a stored
          // 'female' with 'male' and move her targets.
          ...(settings ? { sex } : {}),
          weightLb: parseFloat(weightLb) || 150,
          cutDeficit: parseFloat(cutDeficit) || 500,
          bulkSurplus: parseFloat(bulkSurplus) || 300,
          calMultiplier: parseFloat(calMultiplier) || 15,
          proteinMultiplier: parseFloat(proteinMultiplier) || 1,
          proteinMinMultiplier: parseFloat(proteinMinMultiplier) || 0.8,
          fatMinMultiplier: parseFloat(fatMinMultiplier) || 0.3,
          restTimerDefault: parseInt(restTimerDefault, 10) || 90,
        },
      });
      if (Platform.OS === 'web') alert('Settings saved');
      else Alert.alert('Settings saved');
    } catch (e) {
      const msg = getErrorMessage(e, 'Failed to save settings');
      if (Platform.OS === 'web') alert(msg);
      else Alert.alert('Error', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = () => {
    const doLogout = () => logout();
    if (Platform.OS === 'web') {
      doLogout();
    } else {
      Alert.alert('Sign Out', 'Are you sure?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign Out', style: 'destructive', onPress: doLogout },
      ]);
    }
  };

  const showAlert = useCallback((title: string, message?: string) => {
    if (Platform.OS === 'web') alert(message ? `${title}: ${message}` : title);
    else Alert.alert(title, message);
  }, []);

  // A failed partner read must not render the invite form as if there were no partnership, so the
  // failure is reported once and the section shows the error instead of the form.
  useEffect(() => {
    if (!partnerQuery.isError) {
      partnerErrorShown.current = false;
      return;
    }
    if (partnerErrorShown.current) return;
    partnerErrorShown.current = true;
    showAlert('Error', 'Failed to load partner');
  }, [partnerQuery.isError, showAlert]);

  const partnership = partnerQuery.data?.partnership ?? null;
  const partnerLabel = partnership?.partnerName ?? 'Your partner';

  const handleInvite = async () => {
    const email = partnerEmail.trim();
    if (!email) {
      showAlert('Email required');
      return;
    }
    setPartnerBusy(true);
    try {
      await inviteMutation.mutateAsync({ data: { email } });
      setPartnerEmail('');
      await refetchPartner();
      showAlert('Invite sent');
    } catch (e) {
      showAlert('Error', getErrorMessage(e, 'Failed to send invite'));
    } finally {
      setPartnerBusy(false);
    }
  };

  const handleInviteResponse = async (path: 'accept' | 'decline') => {
    if (!partnership) return;
    const partnerId = partnership.partnerId;
    setPartnerBusy(true);
    try {
      if (path === 'accept') await acceptMutation.mutateAsync({ data: { partnerId } });
      else await declineMutation.mutateAsync({ data: { partnerId } });
      await refetchPartner();
      showAlert(path === 'accept' ? 'Invite accepted' : 'Invite declined');
    } catch (e) {
      showAlert('Error', getErrorMessage(e, path === 'accept' ? 'Failed to accept invite' : 'Failed to decline invite'));
    } finally {
      setPartnerBusy(false);
    }
  };

  const handlePartnerCanWrite = async (value: boolean) => {
    if (!partnership) return;
    setPartnerBusy(true);
    try {
      await permissionsMutation.mutateAsync({
        data: { partnerId: partnership.partnerId, partnerCanWriteMyLibrary: value },
      });
      await refetchPartner();
    } catch (e) {
      showAlert('Error', getErrorMessage(e, 'Failed to update permission'));
    } finally {
      setPartnerBusy(false);
    }
  };

  const inputTheme = {
    colors: {
      onSurfaceVariant: Colors.dark.mutedForeground,
      background: Colors.dark.card,
    },
  };

  const inviteForm = (
    <View style={styles.partnerInviteRow}>
      <TextInput
        label="Partner email"
        value={partnerEmail}
        onChangeText={setPartnerEmail}
        placeholder="partner@example.com"
        autoCapitalize="none"
        keyboardType="email-address"
        mode="outlined"
        style={styles.partnerEmailInput}
        textColor={Colors.dark.foreground}
        outlineColor={Colors.dark.border}
        activeOutlineColor={Colors.primary}
        theme={inputTheme}
      />
      <Pressable
        style={[styles.partnerButton, partnerBusy && styles.disabledButton]}
        onPress={handleInvite}
        disabled={partnerBusy}
        accessibilityRole="button"
        accessibilityLabel="Send invite"
      >
        <Text style={styles.partnerButtonText}>Send invite</Text>
      </Pressable>
    </View>
  );

  if (isLoading && !settings) {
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
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.headerTitle}>Settings</Text>

          <View style={styles.userCard}>
            <Text style={styles.userName}>{user?.name ?? 'User'}</Text>
            <Text style={styles.userEmail}>{user?.email ?? ''}</Text>
          </View>

          <Text style={styles.sectionTitle}>Mode</Text>
          <SegmentedButtons
            value={mode}
            onValueChange={setMode}
            buttons={[
              { value: 'cut', label: 'Cut', checkedColor: Colors.primary },
              { value: 'bulk', label: 'Bulk', checkedColor: Colors.primary },
              { value: 'maintain', label: 'Maintain', checkedColor: Colors.primary },
            ]}
            style={styles.segmented}
            theme={{
              colors: {
                secondaryContainer: Colors.dark.muted,
                onSecondaryContainer: Colors.primary,
                onSurface: Colors.dark.foreground,
                outline: Colors.dark.border,
              },
            }}
          />

          <Text style={styles.sectionTitle}>Sex</Text>
          <SegmentedButtons
            value={sex}
            onValueChange={setSex}
            buttons={[
              { value: 'male', label: 'Male', checkedColor: Colors.primary },
              { value: 'female', label: 'Female', checkedColor: Colors.primary },
            ]}
            style={styles.segmented}
            theme={{
              colors: {
                secondaryContainer: Colors.dark.muted,
                onSecondaryContainer: Colors.primary,
                onSurface: Colors.dark.foreground,
                outline: Colors.dark.border,
              },
            }}
          />

          <TextInput
            label="Weight (lb)"
            value={weightLb}
            onChangeText={setWeightLb}
            keyboardType="numeric"
            mode="outlined"
            style={styles.input}
            textColor={Colors.dark.foreground}
            outlineColor={Colors.dark.border}
            activeOutlineColor={Colors.primary}
            theme={inputTheme}
          />

          {mode === 'cut' && (
            <TextInput
              label="Cut Deficit"
              value={cutDeficit}
              onChangeText={setCutDeficit}
              keyboardType="numeric"
              mode="outlined"
              style={styles.input}
              textColor={Colors.dark.foreground}
              outlineColor={Colors.dark.border}
              activeOutlineColor={Colors.primary}
              theme={inputTheme}
            />
          )}

          {mode === 'bulk' && (
            <TextInput
              label="Bulk Surplus"
              value={bulkSurplus}
              onChangeText={setBulkSurplus}
              keyboardType="numeric"
              mode="outlined"
              style={styles.input}
              textColor={Colors.dark.foreground}
              outlineColor={Colors.dark.border}
              activeOutlineColor={Colors.primary}
              theme={inputTheme}
            />
          )}

          <Text style={styles.sectionTitle}>Macro Targets</Text>

          <TextInput
            label="Calorie Multiplier"
            value={calMultiplier}
            onChangeText={setCalMultiplier}
            keyboardType="numeric"
            mode="outlined"
            style={styles.input}
            textColor={Colors.dark.foreground}
            outlineColor={Colors.dark.border}
            activeOutlineColor={Colors.primary}
            theme={inputTheme}
          />

          <TextInput
            label="Protein Multiplier"
            value={proteinMultiplier}
            onChangeText={setProteinMultiplier}
            keyboardType="numeric"
            mode="outlined"
            style={styles.input}
            textColor={Colors.dark.foreground}
            outlineColor={Colors.dark.border}
            activeOutlineColor={Colors.primary}
            theme={inputTheme}
          />

          <TextInput
            label="Protein Min Multiplier"
            value={proteinMinMultiplier}
            onChangeText={setProteinMinMultiplier}
            keyboardType="numeric"
            mode="outlined"
            style={styles.input}
            textColor={Colors.dark.foreground}
            outlineColor={Colors.dark.border}
            activeOutlineColor={Colors.primary}
            theme={inputTheme}
          />

          <TextInput
            label="Fat Min Multiplier"
            value={fatMinMultiplier}
            onChangeText={setFatMinMultiplier}
            keyboardType="numeric"
            mode="outlined"
            style={styles.input}
            textColor={Colors.dark.foreground}
            outlineColor={Colors.dark.border}
            activeOutlineColor={Colors.primary}
            theme={inputTheme}
          />

          <Text style={styles.sectionTitle}>Timer</Text>

          <TextInput
            label="Rest Timer Default (seconds)"
            value={restTimerDefault}
            onChangeText={setRestTimerDefault}
            keyboardType="numeric"
            mode="outlined"
            style={styles.input}
            textColor={Colors.dark.foreground}
            outlineColor={Colors.dark.border}
            activeOutlineColor={Colors.primary}
            theme={inputTheme}
          />

          <Text style={styles.sectionTitle}>Partner</Text>
          <View style={styles.partnerCard}>
            <Text style={styles.partnerHint}>
              Share your food and exercise libraries with one partner.
            </Text>

            {partnerQuery.isLoading ? (
              <Text style={styles.partnerMuted}>Loading...</Text>
            ) : partnerQuery.isError ? (
              <Text style={styles.partnerMuted}>Failed to load partner</Text>
            ) : !partnership ? (
              inviteForm
            ) : partnership.status === 'pending' && partnership.direction === 'outgoing' ? (
              <View style={styles.partnerRow}>
                <Text style={styles.partnerMuted}>{`Invite sent to ${partnerLabel}`}</Text>
                <View style={styles.partnerBadge}>
                  <Text style={styles.partnerBadgeText}>Pending</Text>
                </View>
              </View>
            ) : partnership.status === 'pending' ? (
              <View>
                <Text style={styles.partnerName}>{`${partnerLabel} invited you`}</Text>
                <View style={styles.partnerActions}>
                  <Pressable
                    style={[styles.partnerButton, styles.partnerButtonFlex, partnerBusy && styles.disabledButton]}
                    onPress={() => handleInviteResponse('accept')}
                    disabled={partnerBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Accept invite"
                  >
                    <Text style={styles.partnerButtonText}>Accept</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.partnerSecondaryButton, styles.partnerButtonFlex, partnerBusy && styles.disabledButton]}
                    onPress={() => handleInviteResponse('decline')}
                    disabled={partnerBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Decline invite"
                  >
                    <Text style={styles.partnerSecondaryText}>Decline</Text>
                  </Pressable>
                </View>
              </View>
            ) : partnership.status === 'accepted' ? (
              <View>
                <Text style={styles.partnerName}>{partnerLabel}</Text>
                <View style={styles.partnerRow}>
                  <View style={styles.partnerRowText}>
                    <Text style={styles.partnerMuted}>{`You can edit ${partnerLabel}'s library`}</Text>
                    <Text style={styles.partnerCaption}>{`Only ${partnerLabel} can change this`}</Text>
                  </View>
                  <Switch
                    value={partnership.canWritePartnerLibrary}
                    disabled
                    trackColor={{ false: Colors.dark.muted, true: Colors.primary }}
                    thumbColor={Colors.dark.foreground}
                    accessibilityLabel={`You can edit ${partnerLabel}'s library`}
                  />
                </View>
                <View style={styles.partnerRow}>
                  <Text style={styles.partnerBody}>{`${partnerLabel} can edit your library`}</Text>
                  <Switch
                    value={partnership.partnerCanWriteMyLibrary}
                    onValueChange={handlePartnerCanWrite}
                    disabled={partnerBusy}
                    trackColor={{ false: Colors.dark.muted, true: Colors.primary }}
                    thumbColor={Colors.dark.foreground}
                    accessibilityLabel={`${partnerLabel} can edit your library`}
                  />
                </View>
              </View>
            ) : (
              <View>
                <Text style={styles.partnerMuted}>Invite declined</Text>
                {inviteForm}
              </View>
            )}
          </View>

          <Pressable
            style={[styles.saveButton, (saving || !settings) && styles.disabledButton]}
            onPress={handleSave}
            disabled={saving || !settings}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.saveButtonText}>Save</Text>
            )}
          </Pressable>

          <Pressable style={styles.signOutButton} onPress={handleSignOut}>
            <Text style={styles.signOutText}>Sign Out</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.dark.background },
  flex: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scrollContent: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl, paddingTop: Spacing.md },
  headerTitle: { fontSize: 28, fontFamily: Fonts.display, color: Colors.dark.foreground, letterSpacing: -0.5, marginBottom: Spacing.lg },
  userCard: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.dark.border,
  },
  userName: { fontSize: 18, fontFamily: Fonts.heading, color: Colors.dark.foreground },
  userEmail: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.mutedForeground, marginTop: 4 },
  sectionTitle: {
    fontSize: 16,
    fontFamily: Fonts.heading,
    color: Colors.dark.foreground,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  segmented: { marginBottom: Spacing.md },
  input: {
    marginBottom: Spacing.md,
    backgroundColor: Colors.dark.card,
  },
  partnerCard: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.dark.border,
  },
  partnerHint: {
    fontSize: 12,
    fontFamily: Fonts.body,
    color: Colors.dark.mutedForeground,
    marginBottom: Spacing.sm,
  },
  partnerMuted: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.mutedForeground },
  partnerCaption: {
    fontSize: 11,
    fontFamily: Fonts.body,
    color: Colors.dark.mutedForeground,
    marginTop: 2,
  },
  partnerBody: { fontSize: 14, fontFamily: Fonts.body, color: Colors.dark.foreground },
  partnerName: {
    fontSize: 14,
    fontFamily: Fonts.bodySemiBold,
    color: Colors.dark.foreground,
    marginBottom: Spacing.sm,
  },
  partnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  partnerRowText: { flex: 1 },
  partnerBadge: {
    backgroundColor: Colors.dark.muted,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
  },
  partnerBadgeText: { fontSize: 10, fontFamily: Fonts.bodyMedium, color: Colors.dark.mutedForeground },
  partnerActions: { flexDirection: 'row', gap: Spacing.sm },
  partnerButtonFlex: { flex: 1 },
  partnerButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  partnerButtonText: { fontSize: 14, fontFamily: Fonts.bodySemiBold, color: Colors.dark.background },
  partnerSecondaryButton: {
    borderWidth: 1,
    borderColor: Colors.dark.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  partnerSecondaryText: { fontSize: 14, fontFamily: Fonts.bodySemiBold, color: Colors.dark.foreground },
  partnerInviteRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  partnerEmailInput: { flex: 1, backgroundColor: Colors.dark.card },
  saveButton: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: Radius.md,
    alignItems: 'center',
    marginTop: Spacing.lg,
    minHeight: 48,
    justifyContent: 'center',
  },
  disabledButton: { opacity: 0.6 },
  saveButtonText: { color: '#fff', fontSize: 16, fontFamily: Fonts.bodySemiBold, fontWeight: '600' },
  signOutButton: {
    marginTop: Spacing.lg,
    paddingVertical: 14,
    borderRadius: Radius.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.destructive,
    minHeight: 48,
    justifyContent: 'center',
  },
  signOutText: { color: Colors.destructive, fontSize: 16, fontFamily: Fonts.bodySemiBold, fontWeight: '600' },
});
