import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useState } from 'react';

import { Card } from '@/components/ui/card';
import { Brand, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';
import { useAuth } from '@/store/AuthContext';

export default function SettingsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state, resetData } = useAppStore();
  const { email, displayName, signOut, deleteAccount } = useAuth();
  const [reminders, setReminders] = useState(true);
  const [weeklyDigest, setWeeklyDigest] = useState(false);
  const [busy, setBusy] = useState(false);

  const name = displayName ?? 'Your account';

  const confirmReset = () =>
    Alert.alert('Reset demo data', 'This restores the sample inventory and list.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: resetData },
    ]);

  const confirmSignOut = () =>
    Alert.alert('Sign out', 'Your data stays safe in the cloud.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        onPress: () => void signOut().catch(() => {}),
      },
    ]);

  const confirmDelete = () =>
    Alert.alert(
      'Delete account',
      'This permanently deletes your account and all cloud data. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            void (async () => {
              setBusy(true);
              try {
                await deleteAccount();
              } catch (err) {
                Alert.alert(
                  'Could not delete account',
                  err instanceof Error ? err.message : 'Please try again.',
                );
              } finally {
                setBusy(false);
              }
            })(),
        },
      ],
    );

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
        </Card>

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
            onPress={confirmSignOut}
            style={styles.row}
            disabled={busy}>
            <Ionicons name="log-out-outline" size={20} color={Brand.green700} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>Sign out</Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
                {email}
              </Text>
            </View>
          </Pressable>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <Pressable
            accessibilityRole="button"
            onPress={confirmDelete}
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
});
