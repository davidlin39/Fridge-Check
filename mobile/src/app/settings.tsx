import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useState } from 'react';

import { Card } from '@/components/ui/card';
import { Brand, Spacing } from '@/constants/theme';
import { DEFAULT_STORE_PREFS } from '@/domain/storePreferences';
import { DISTANCE_OPTIONS_MILES } from '@/domain/stores';
import type { StoreOptimizationStrategy } from '@/domain/types';
import { alertDialog, confirmDialog } from '@/lib/dialogs';
import {
  cancelAllNotifications,
  requestNotificationPermission,
} from '@/lib/notifications';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';
import { useAuth } from '@/store/AuthContext';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function SettingsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    resetData,
    setPredictionPrefs,
    setStorePrefs,
    setPrimaryStore,
    toggleFavoriteStore,
    removeSavedStore,
    clearShoppingHistory,
  } = useAppStore();
  const { email, displayName, isGuest, signOut, deleteAccount } = useAuth();
  const [reminders, setReminders] = useState(true);
  const [weeklyDigest, setWeeklyDigest] = useState(false);
  const [busy, setBusy] = useState(false);

  const name = displayName ?? 'Your account';
  const predPrefs = state.predictionPrefs;
  const storePrefs = state.storePrefs ?? DEFAULT_STORE_PREFS;
  const savedStores = state.savedStores ?? [];
  const tripCount = (state.shoppingTrips ?? []).length;
  const setPred = (patch: Partial<typeof predPrefs>) =>
    setPredictionPrefs({ ...predPrefs, ...patch });
  const setStorePref = (patch: Partial<typeof storePrefs>) =>
    setStorePrefs({ ...storePrefs, ...patch });

  const confirmClearStoreHistory = async () => {
    const ok = await confirmDialog(
      'Clear shopping location history',
      'This removes your recorded shopping trip history used for store personalization. Your saved stores remain intact.',
      { confirmLabel: 'Clear history', destructive: true },
    );
    if (ok) clearShoppingHistory();
  };

  const toggleNotifications = async (on: boolean) => {
    if (!on) {
      setPred({ notificationsEnabled: false });
      await cancelAllNotifications();
      return;
    }
    // Permission is requested only here — at the moment the user opts in.
    const granted = await requestNotificationPermission();
    if (granted) {
      setPred({ notificationsEnabled: true });
    } else {
      alertDialog(
        'Notifications unavailable',
        'Permission was not granted. Predictions still work — you can re-enable this later in system settings.',
      );
    }
  };

  const confirmReset = async () => {
    const ok = await confirmDialog(
      'Reset demo data',
      'This restores the sample inventory and list.',
      { confirmLabel: 'Reset', destructive: true },
    );
    if (ok) resetData();
  };

  const confirmSignOut = async () => {
    const ok = await confirmDialog(
      isGuest ? 'Exit demo' : 'Sign out',
      isGuest
        ? 'Return to the sign-in screen?'
        : 'Your data stays safe in the cloud.',
      { confirmLabel: isGuest ? 'Exit demo' : 'Sign out' },
    );
    if (ok) void signOut().catch(() => {});
  };

  const confirmDelete = async () => {
    const ok = await confirmDialog(
      'Delete account',
      'This permanently deletes your account and all cloud data. This cannot be undone.',
      { confirmLabel: 'Delete', destructive: true },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await deleteAccount();
    } catch (err) {
      alertDialog(
        'Could not delete account',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close settings"
          onPress={() => router.back()}
          style={[styles.closeBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="chevron-down" size={20} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Profile & Settings</Text>
        <View style={styles.closeBtn} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <Card style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{name[0]?.toUpperCase()}</Text>
          </View>
          <View style={styles.profileText}>
            <Text style={[styles.profileName, { color: theme.text }]}>{name}</Text>
            <Text style={[styles.profileMeta, { color: theme.textSecondary }]}>
              {email ?? 'Signed in'} · {state.inventory.length} items
            </Text>
          </View>
        </Card>

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>PREFERENCES</Text>
        <Card style={styles.group}>
          <ToggleRow
            icon="notifications-outline"
            title="Expiry reminders"
            subtitle="Nudge me before food expires"
            value={reminders}
            onChange={setReminders}
          />
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <ToggleRow
            icon="newspaper-outline"
            title="Weekly kitchen digest"
            subtitle="Summary of scans and purchases"
            value={weeklyDigest}
            onChange={setWeeklyDigest}
          />
        </Card>

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>MY STORES</Text>
        <Card style={styles.group}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/nearby-stores')}
            style={styles.row}>
            <Ionicons name="storefront-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Find &amp; add stores</Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                {savedStores.length === 0
                  ? 'No saved stores yet'
                  : `${savedStores.length} saved · ${tripCount} recorded trip${tripCount === 1 ? '' : 's'}`}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
          </Pressable>

          {savedStores.map((store) => {
            const isPrimary = storePrefs.primaryStoreId === store.id;
            return (
              <View key={store.id}>
                <View style={[styles.divider, { backgroundColor: theme.border }]} />
                <View style={styles.row}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isPrimary
                        ? `Unset ${store.name} as primary store`
                        : `Set ${store.name} as primary store`
                    }
                    onPress={() => setPrimaryStore(isPrimary ? null : store.id)}
                    style={styles.storeRowMain}>
                    <Ionicons
                      name={isPrimary ? 'checkmark-circle' : 'ellipse-outline'}
                      size={20}
                      color={isPrimary ? Brand.green700 : theme.textSecondary}
                    />
                    <View style={styles.rowText}>
                      <Text style={[styles.rowTitle, { color: theme.text }]}>
                        {store.name}
                        {isPrimary ? ' (Primary)' : ''}
                      </Text>
                      {(store.label || store.address) && (
                        <Text
                          style={[styles.rowSub, { color: theme.textSecondary }]}
                          numberOfLines={1}>
                          {[store.label, store.address].filter(Boolean).join(' · ')}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      store.favorite ? `Unfavorite ${store.name}` : `Favorite ${store.name}`
                    }
                    onPress={() => toggleFavoriteStore(store.id)}
                    hitSlop={8}>
                    <Ionicons
                      name={store.favorite ? 'heart' : 'heart-outline'}
                      size={18}
                      color={store.favorite ? Brand.red : theme.textSecondary}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${store.name}`}
                    onPress={() => removeSavedStore(store.id)}
                    hitSlop={8}>
                    <Ionicons name="trash-outline" size={18} color={theme.textSecondary} />
                  </Pressable>
                </View>
              </View>
            );
          })}

          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <ToggleRow
            icon="sparkles-outline"
            title="Store personalization"
            subtitle="Learn preferred stores from shopping trips"
            value={storePrefs.personalizationEnabled}
            onChange={(v) => setStorePref({ personalizationEnabled: v })}
          />

          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <View style={styles.row}>
            <Ionicons name="navigate-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Maximum travel distance</Text>
              <View style={styles.dayChips}>
                {DISTANCE_OPTIONS_MILES.map((miles) => {
                  const active = storePrefs.maxDistanceMiles === miles;
                  return (
                    <Pressable
                      key={miles}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setStorePref({ maxDistanceMiles: miles })}
                      style={[styles.distChip, active && styles.dayChipActive]}>
                      <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>
                        {miles} mi
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <View style={styles.row}>
            <Ionicons name="options-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>
                Store ranking priority
              </Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                Choose how shopping list estimates pick a store
              </Text>
              <View style={styles.dayChips}>
                {(
                  [
                    { key: 'lowest-price', label: 'Lowest price' },
                    { key: 'preferred-store', label: 'Preferred' },
                    { key: 'closest-store', label: 'Closest' },
                    { key: 'balanced', label: 'Balanced' },
                  ] as { key: StoreOptimizationStrategy; label: string }[]
                ).map((opt) => {
                  const active = (storePrefs.optimizationStrategy ?? 'balanced') === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setStorePref({ optimizationStrategy: opt.key })}
                      style={[styles.distChip, active && styles.dayChipActive]}>
                      <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <Pressable
            accessibilityRole="button"
            onPress={confirmClearStoreHistory}
            style={styles.row}>
            <Ionicons name="time-outline" size={20} color={Brand.red} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: Brand.red }]}>
                Clear shopping location history
              </Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                {tripCount === 0
                  ? 'No recorded trips'
                  : `Remove ${tripCount} recorded shopping trip${tripCount === 1 ? '' : 's'}`}
              </Text>
            </View>
          </Pressable>
        </Card>

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>PERSONALIZATION</Text>
        <Card style={styles.group}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/essentials')}
            style={styles.row}>
            <Ionicons name="star-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>My Essentials</Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                Learned staples and restock preferences
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
          </Pressable>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/insights')}
            style={styles.row}>
            <Ionicons name="analytics-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Insights</Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                Consumption trends, cadence, and shortages
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
          </Pressable>
        </Card>

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>PREDICTIONS</Text>
        <Card style={styles.group}>
          <View style={styles.row}>
            <Ionicons name="cart-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Shopping days</Text>
              <View style={styles.dayChips}>
                {WEEKDAYS.map((d, i) => {
                  const active = predPrefs.shoppingDays.includes(i);
                  return (
                    <Pressable
                      key={i}
                      accessibilityRole="button"
                      accessibilityLabel={`Shop on ${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][i]}`}
                      style={[styles.dayChip, active && styles.dayChipActive]}
                      onPress={() =>
                        setPred({
                          shoppingDays: active
                            ? predPrefs.shoppingDays.filter((x) => x !== i)
                            : [...predPrefs.shoppingDays, i].sort(),
                        })
                      }>
                      <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>
                        {d}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <StepperRow
            icon="calendar-outline"
            title="Coverage"
            subtitle="Days of groceries to buy for"
            value={predPrefs.coverageDays}
            min={1}
            max={30}
            suffix="d"
            onChange={(v) => setPred({ coverageDays: v })}
          />
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <StepperRow
            icon="timer-outline"
            title="Remind me when"
            subtitle="Predicted days of supply remaining"
            value={predPrefs.reminderDays}
            min={1}
            max={14}
            suffix="d"
            onChange={(v) => setPred({ reminderDays: v })}
          />
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <StepperRow
            icon="shield-checkmark-outline"
            title="Safety stock"
            subtitle="Extra days of buffer on top"
            value={predPrefs.safetyDays}
            min={0}
            max={14}
            suffix="d"
            onChange={(v) => setPred({ safetyDays: v })}
          />
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <ToggleRow
            icon="bulb-outline"
            title="Proactive suggestions"
            subtitle="Show 'Running low soon' on Home"
            value={predPrefs.autoSuggest}
            onChange={(v) => setPred({ autoSuggest: v })}
          />
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <ToggleRow
            icon="notifications-outline"
            title="Shortage reminders"
            subtitle="Local notifications — opt-in, cancellable anytime"
            value={predPrefs.notificationsEnabled}
            onChange={(v) => void toggleNotifications(v)}
          />
        </Card>

        {__DEV__ && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>DEVELOPER</Text>
            <Card style={styles.group}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/dev-simulator')}
                style={styles.row}>
                <Ionicons name="flask-outline" size={20} color={Brand.green700} />
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>
                    Prediction simulator
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                    90-day fixture · predicted vs actual depletion
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
              </Pressable>
            </Card>
          </>
        )}

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>DATA</Text>
        <Card style={styles.group}>
          <Pressable
            accessibilityRole="button"
            onPress={confirmReset}
            style={styles.row}>
            <Ionicons name="refresh-outline" size={20} color={Brand.red} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: Brand.red }]}>Reset demo data</Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                Restore the sample inventory and list
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
          </Pressable>
        </Card>

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>ACCOUNT</Text>
        <Card style={styles.group}>
          <Pressable
            accessibilityRole="button"
            onPress={() => void confirmSignOut()}
            style={styles.row}
            disabled={busy}>
            <Ionicons name="log-out-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>
                {isGuest ? 'Exit demo' : 'Sign out'}
              </Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                {isGuest ? 'Guest demo mode · local storage only' : email}
              </Text>
            </View>
          </Pressable>
          {!isGuest && (
            <>
              <View style={[styles.divider, { backgroundColor: theme.border }]} />
              <Pressable
                accessibilityRole="button"
                onPress={() => void confirmDelete()}
                style={styles.row}
                disabled={busy}>
                <Ionicons name="trash-outline" size={20} color={Brand.red} />
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: Brand.red }]}>Delete account</Text>
                  <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                    Permanently remove your account and data
                  </Text>
                </View>
              </Pressable>
            </>
          )}
        </Card>

        <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>ABOUT</Text>
        <Card style={styles.group}>
          <View style={styles.row}>
            <Ionicons name="leaf-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Fridge Check</Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                Phase 4 · cloud sync via Supabase
              </Text>
            </View>
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

function StepperRow({
  icon,
  title,
  subtitle,
  value,
  min,
  max,
  suffix,
  onChange,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  onChange: (v: number) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={20} color={Brand.green700} />
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: theme.text }]}>{title}</Text>
        <Text style={[styles.rowSub, { color: theme.textSecondary }]}>{subtitle}</Text>
      </View>
      <View style={styles.stepper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${title}`}
          style={styles.stepBtn}
          disabled={value <= min}
          onPress={() => onChange(Math.max(min, value - 1))}>
          <Ionicons
            name="remove"
            size={16}
            color={value <= min ? theme.textSecondary : Brand.green900}
          />
        </Pressable>
        <Text style={[styles.stepValue, { color: theme.text }]}>
          {value}
          {suffix}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${title}`}
          style={styles.stepBtn}
          disabled={value >= max}
          onPress={() => onChange(Math.min(max, value + 1))}>
          <Ionicons
            name="add"
            size={16}
            color={value >= max ? theme.textSecondary : Brand.green900}
          />
        </Pressable>
      </View>
    </View>
  );
}

function ToggleRow({
  icon,
  title,
  subtitle,
  value,
  onChange,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={20} color={Brand.green700} />
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: theme.text }]}>{title}</Text>
        <Text style={[styles.rowSub, { color: theme.textSecondary }]}>{subtitle}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: theme.backgroundElement, true: Brand.green500 }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five,
    gap: Spacing.two,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    marginBottom: Spacing.two,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Brand.green900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '700',
  },
  profileText: {
    flex: 1,
    gap: 3,
  },
  profileName: {
    fontSize: 19,
    fontWeight: '700',
  },
  profileMeta: {
    fontSize: 13,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: Spacing.three,
    marginBottom: Spacing.one,
    paddingHorizontal: Spacing.one,
  },
  group: {
    padding: 0,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 13,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 46,
  },
  dayChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: Spacing.two,
  },
  dayChip: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.green100,
  },
  distChip: {
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.green100,
  },
  storeRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  dayChipActive: { backgroundColor: Brand.green900 },
  dayChipText: { color: Brand.green900, fontSize: 13, fontWeight: '700' },
  dayChipTextActive: { color: '#FFFFFF' },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.green100,
  },
  stepValue: {
    minWidth: 34,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
  },
});
