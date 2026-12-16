/**
 * Local-notification plumbing for Phase 7 predictions.
 *
 * `expo-notifications` is lazy-imported — the module doesn't exist on web,
 * and nothing here runs at import time. Scheduling is whole-plan: every
 * sync cancels pending notifications and schedules the freshly computed
 * set, so retracted predictions never fire and duplicates can't build up.
 * Everything degrades silently when permission is denied — predictions
 * work fine without notifications.
 *
 * Local notifications work in Expo Go; remote push needs a dev build
 * (not used here).
 */

import type { PlannedNotification } from '@/domain/predictions';

type NotificationsModule = typeof import('expo-notifications');

let handlerReady = false;

async function notificationsModule(): Promise<NotificationsModule | null> {
  try {
    const N = await import('expo-notifications');
    if (!handlerReady) {
      N.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: false,
          shouldSetBadge: false,
        }),
      });
      handlerReady = true;
    }
    return N;
  } catch {
    return null; // platform without notification support (web SSR)
  }
}

/**
 * Requests permission — call ONLY in response to the user enabling
 * notifications (never on launch). Returns whether we're allowed.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  const N = await notificationsModule();
  if (!N) return false;
  try {
    const current = await N.getPermissionsAsync();
    if (current.granted) return true;
    const res = await N.requestPermissionsAsync();
    return res.granted;
  } catch {
    return false;
  }
}

export async function notificationPermissionGranted(): Promise<boolean> {
  const N = await notificationsModule();
  if (!N) return false;
  try {
    return (await N.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/**
 * Replaces all scheduled notifications with `planned`. Cancel-all first is
 * what makes outdated predictions disappear and prevents duplicates.
 */
export async function syncNotifications(planned: PlannedNotification[]): Promise<void> {
  const N = await notificationsModule();
  if (!N) return;
  try {
    await N.cancelAllScheduledNotificationsAsync();
    for (const p of planned) {
      await N.scheduleNotificationAsync({
        content: { title: p.title, body: p.body, data: { kind: p.kind } },
        trigger: {
          type: N.SchedulableTriggerInputTypes.DATE,
          date: new Date(p.fireAt),
        },
      });
    }
  } catch {
    // Best-effort — denied permission or a missing channel just skips.
  }
}

/** Clears every pending notification (user disabled reminders). */
export async function cancelAllNotifications(): Promise<void> {
  const N = await notificationsModule();
  if (!N) return;
  try {
    await N.cancelAllScheduledNotificationsAsync();
  } catch {
    // ignore
  }
}
