import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, Switch,
  ActivityIndicator, Alert, Platform, KeyboardAvoidingView, Linking,
} from 'react-native';
import { TextInput, SegmentedButtons } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetPartnerQueryKey,
  useGetSettings, useUpdateSettings, useGetMobileAuthMe,
  useGetPartner, useInvitePartner, useAcceptPartnerInvite,
  useDeclinePartnerInvite, useUpdatePartnerPermissions, useRemovePartner,
} from '@/src/api/generated/api';
import { getErrorMessage } from '@/src/api/customFetch';
import { useAuth } from '@/src/contexts/AuthContext';
import { Colors, Fonts, Spacing, Radius } from '@/src/theme';
import { isSex, DEFAULT_SEX } from '@/src/utils/macros';
import { resolveUpdateStatus, type Release, type UpdateStatus } from '@/src/utils/appUpdate';
import type { PartnerState, UserSettings } from '@/src/api/generated/schemas';

// The list endpoint is mandatory: every release sets prerelease: true, so /releases/latest
// answers 404 and the row would read "Could not check for updates" forever.
const RELEASES_URL = 'https://api.github.com/repos/SoundsLikeJonny/FitTrk/releases?per_page=10';
// One-shot abort for a stalled connection. It is not a poll: it fires once per check.
const UPDATE_CHECK_TIMEOUT_MS = 10_000;
// Expo inlines EXPO_PUBLIC_* at build time; the APK workflow bakes in github.run_number.
const INSTALLED_BUILD_RAW = process.env.EXPO_PUBLIC_APP_BUILD;

export default function SettingsScreen() {
  const { user, logout } = useAuth();
  const { data: settings, isLoading, refetch } = useGetSettings();
  const updateMutation = useUpdateSettings();

  const queryClient = useQueryClient();
  // The key carries the user id because the QueryClient lives at module scope and outlives a
  // logout. Without the id, the next user reads the previous user's partner for one round trip.
  const partnerQueryKey = useMemo(
    () => [...getGetPartnerQueryKey(), user?.id ?? 'anonymous'],
    [user?.id],
  );
  const partnerQuery = useGetPartner({ query: { queryKey: partnerQueryKey } });
  const { refetch: refetchPartner } = partnerQuery;
  const inviteMutation = useInvitePartner();
  const acceptMutation = useAcceptPartnerInvite();
  const declineMutation = useDeclinePartnerInvite();
  const permissionsMutation = useUpdatePartnerPermissions();
  const removeMutation = useRemovePartner();
  // `refetch()` resolves after a failed refetch, so the post-mutation refetch cannot be told
  // apart from a genuine failed read by its rejection. This flag marks the one refetch that
  // follows a successful mutation, and that refetch must not add a second alert.
  const suppressLoadAlert = useRef(false);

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
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  // The in-flight check outlives the screen unless the mount cleanup can reach it. The ref holds
  // the controller and the one-shot abort timer, so the cleanup can abort and clear both.
  const updateCheckRef = useRef<{ controller: AbortController; timer: ReturnType<typeof setTimeout> } | null>(null);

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

  // One request per call, no retry and no poll: a 403, a 404, a thrown fetch and a bad body all
  // land in the could-not-check state, and the user runs the check again by hand.
  const runUpdateCheck = useCallback(async () => {
    setCheckingUpdate(true);
    // A stale result must not stay tappable while a new check runs.
    setUpdateStatus(null);
    const controller = new AbortController();
    // A stalled connection never settles, so the row would stay on "Checking..." and the control
    // would stay disabled. The one-shot abort turns that into the could-not-check state.
    const timer = setTimeout(() => controller.abort(), UPDATE_CHECK_TIMEOUT_MS);
    updateCheckRef.current = { controller, timer };
    try {
      const response = await fetch(RELEASES_URL, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        setUpdateStatus(resolveUpdateStatus(INSTALLED_BUILD_RAW, { ok: false, reason: 'http' }));
        return;
      }
      const releases = (await response.json()) as Release[];
      setUpdateStatus(resolveUpdateStatus(INSTALLED_BUILD_RAW, { ok: true, releases }));
    } catch {
      // An abort lands here too, so a stalled request reads as a network failure.
      setUpdateStatus(resolveUpdateStatus(INSTALLED_BUILD_RAW, { ok: false, reason: 'network' }));
    } finally {
      clearTimeout(timer);
      if (updateCheckRef.current?.controller === controller) updateCheckRef.current = null;
      setCheckingUpdate(false);
    }
  }, []);

  // Mount only. The tab screen stays mounted, so a focus or interval check would repeat the
  // request on every tab switch.
  useEffect(() => {
    void runUpdateCheck();
    return () => {
      const inFlight = updateCheckRef.current;
      if (!inFlight) return;
      inFlight.controller.abort();
      clearTimeout(inFlight.timer);
      updateCheckRef.current = null;
    };
  }, [runUpdateCheck]);

  const handleDownloadApk = async (apkUrl: string) => {
    try {
      await Linking.openURL(apkUrl);
    } catch (e) {
      showAlert('Error', getErrorMessage(e, 'Could not open the download link'));
    }
  };

  // A failed partner read alerts once per failed fetch cycle, and `errorUpdatedAt` changes once
  // per cycle. A read that fails with no cached data renders the error branch with a Retry
  // control, not the invite form. The refetch that follows a successful mutation sets
  // `suppressLoadAlert`, so that refetch adds no alert of its own.
  useEffect(() => {
    if (!partnerQuery.isError) return;
    if (suppressLoadAlert.current) {
      suppressLoadAlert.current = false;
      return;
    }
    showAlert('Error', 'Failed to load partner');
  }, [partnerQuery.isError, partnerQuery.errorUpdatedAt, showAlert]);

  const partnership = partnerQuery.data?.partnership ?? null;
  const partnerLabel = partnership?.partnerName ?? 'Your partner';

  // The mutation response already carries the new PartnerState. Write it into the cache before
  // the refetch, so a failed refetch cannot leave the old Switch position or a stale pending
  // invite on screen. The refetch then corrects the cache when it succeeds.
  const applyPartnerState = useCallback(
    async (data: { partnership: PartnerState }) => {
      queryClient.setQueryData(partnerQueryKey, data);
      suppressLoadAlert.current = true;
      const result = await refetchPartner();
      if (!result.isError) suppressLoadAlert.current = false;
    },
    [queryClient, partnerQueryKey, refetchPartner],
  );

  const handleInvite = async () => {
    const email = partnerEmail.trim();
    if (!email) {
      showAlert('Email required');
      return;
    }
    setPartnerBusy(true);
    try {
      const data = await inviteMutation.mutateAsync({ data: { email } });
      setPartnerEmail('');
      await applyPartnerState(data);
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
      const data = path === 'accept'
        ? await acceptMutation.mutateAsync({ data: { partnerId } })
        : await declineMutation.mutateAsync({ data: { partnerId } });
      await applyPartnerState(data);
      showAlert(path === 'accept' ? 'Invite accepted' : 'Invite declined');
    } catch (e) {
      showAlert('Error', getErrorMessage(e, path === 'accept' ? 'Failed to accept invite' : 'Failed to decline invite'));
    } finally {
      setPartnerBusy(false);
    }
  };

  // The row is deleted, not soft-deleted, so the cache is written with the null state the invite
  // form reads. `applyPartnerState` takes a non-null PartnerState and cannot carry this response.
  const handleRemovePartner = (kind: 'remove' | 'cancel') => {
    if (!partnership) return;
    const partnerId = partnership.partnerId;
    const title = kind === 'remove' ? 'Remove partner?' : 'Cancel this invite?';
    const message = kind === 'remove'
      ? 'This ends the partnership for both of you. Shared entries stay in your logs.'
      : 'This withdraws the invite. You can send a new one afterwards.';
    const confirm = async () => {
      setPartnerBusy(true);
      try {
        await removeMutation.mutateAsync({ data: { partnerId } });
        queryClient.setQueryData(partnerQueryKey, { partnership: null, partnerActiveSessionId: null });
        suppressLoadAlert.current = true;
        const result = await refetchPartner();
        if (!result.isError) suppressLoadAlert.current = false;
        showAlert(kind === 'remove' ? 'Partner removed' : 'Request cancelled');
      } catch (e) {
        showAlert('Error', getErrorMessage(e, kind === 'remove' ? 'Failed to remove partner' : 'Failed to cancel request'));
      } finally {
        setPartnerBusy(false);
      }
    };
    if (Platform.OS === 'web') {
      // Alert.alert renders no buttons on web, so the confirm falls back to the browser dialog.
      if (window.confirm(`${title}\n\n${message}`)) void confirm();
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: kind === 'remove' ? 'Remove' : 'Cancel invite',
        style: 'destructive',
        onPress: () => { void confirm(); },
      },
    ]);
  };

  const handlePartnerCanWrite = async (value: boolean) => {
    if (!partnership) return;
    setPartnerBusy(true);
    try {
      const data = await permissionsMutation.mutateAsync({
        data: { partnerId: partnership.partnerId, partnerCanWriteMyLibrary: value },
      });
      await applyPartnerState(data);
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

  const installedBuildLabel = INSTALLED_BUILD_RAW && INSTALLED_BUILD_RAW.trim() !== ''
    ? `Installed build ${INSTALLED_BUILD_RAW.trim()}`
    : 'Installed build unknown';

  const updateStatusLabel = checkingUpdate || !updateStatus
    ? 'Checking...'
    : updateStatus.kind === 'current'
      ? 'Up to date'
      : updateStatus.kind === 'available'
        ? `Update available: build ${updateStatus.latestBuild}`
        : updateStatus.kind === 'unknown-build'
          ? 'Installed build unknown'
          : 'Could not check for updates';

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
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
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
            ) : partnerQuery.isError && !partnerQuery.data ? (
              <View>
                <Text style={styles.partnerError}>Failed to load partner</Text>
                <Pressable
                  style={[styles.partnerSecondaryButton, styles.partnerRetryButton, partnerBusy && styles.disabledButton]}
                  onPress={() => refetchPartner()}
                  disabled={partnerBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Retry partner load"
                >
                  <Text style={styles.partnerSecondaryText}>Retry</Text>
                </Pressable>
              </View>
            ) : !partnership ? (
              inviteForm
            ) : partnership.status === 'pending' && partnership.direction === 'outgoing' ? (
              <View>
                <View style={styles.partnerRow}>
                  <Text style={styles.partnerMuted}>{`Invite sent to ${partnerLabel}`}</Text>
                  <View style={styles.partnerBadge}>
                    <Text style={styles.partnerBadgeText}>Pending</Text>
                  </View>
                </View>
                <Pressable
                  style={[styles.partnerSecondaryButton, styles.partnerRemoveButton, partnerBusy && styles.disabledButton]}
                  onPress={() => handleRemovePartner('cancel')}
                  disabled={partnerBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel request"
                >
                  <Text style={styles.partnerSecondaryText}>Cancel request</Text>
                </Pressable>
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
                <Pressable
                  style={[styles.signOutButton, styles.partnerRemoveButton, partnerBusy && styles.disabledButton]}
                  onPress={() => handleRemovePartner('remove')}
                  disabled={partnerBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Remove partner"
                >
                  <Text style={styles.signOutText}>Remove partner</Text>
                </Pressable>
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

          <Text style={styles.sectionTitle}>App Update</Text>
          <View style={styles.updateCard}>
            <Text style={styles.partnerMuted}>{installedBuildLabel}</Text>
            {updateStatus?.kind !== 'unknown-build' && (
              <Text style={styles.updateStatus} accessibilityLiveRegion="polite">{updateStatusLabel}</Text>
            )}
            {updateStatus?.kind === 'available' && !checkingUpdate && (
              <Pressable
                style={[styles.partnerButton, styles.updateControl]}
                onPress={() => handleDownloadApk(updateStatus.apkUrl)}
                accessibilityRole="button"
                accessibilityLabel="Download APK"
              >
                <Text style={styles.partnerButtonText}>Download APK</Text>
              </Pressable>
            )}
            <Pressable
              style={[styles.partnerSecondaryButton, styles.updateControl, checkingUpdate && styles.disabledButton]}
              onPress={() => void runUpdateCheck()}
              disabled={checkingUpdate}
              accessibilityRole="button"
              accessibilityLabel="Check for updates"
              accessibilityState={{ disabled: checkingUpdate, busy: checkingUpdate }}
            >
              <Text style={styles.partnerSecondaryText}>Check for updates</Text>
            </Pressable>
          </View>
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
  partnerError: { fontSize: 14, fontFamily: Fonts.body, color: Colors.destructive },
  partnerRetryButton: { marginTop: Spacing.sm, alignSelf: 'flex-start' },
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
  partnerRemoveButton: { marginTop: Spacing.sm },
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
  updateCard: {
    backgroundColor: Colors.dark.card,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    gap: Spacing.sm,
  },
  updateStatus: { fontSize: 14, fontFamily: Fonts.bodySemiBold, color: Colors.dark.foreground },
  updateControl: { alignSelf: 'flex-start', minWidth: 160 },
});
