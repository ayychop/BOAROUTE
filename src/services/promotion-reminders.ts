import * as Notifications from 'expo-notifications';
import { formatDateTime } from '@/lib/format';
import { isExpired, reminderTime, type Promotion } from '@/lib/promotions';
import { channelFor, isMuted } from '@/lib/sound-mute';
import { notifyAllowedAt } from '@/lib/work-status';
import { PROMOTION_CHANNEL, configureNotifications, ensureNotificationPermission } from '@/services/notifications';

export const PROMOTION_REMINDER_KIND = 'promotion-reminder';

const dataOf = (n: Notifications.NotificationRequest) => n.content.data as { kind?: string; promotionId?: string } | null;

/**
 * Schedules the local notification that fires 24 hours before a deal ends.
 * Asks for notification permission the first time. Returns the notification id,
 * or null when there is nothing to schedule (less than a day left) or the
 * person declined notifications. Never throws: the deal itself is still saved.
 */
export async function schedulePromotionReminder(promo: Promotion, now = Date.now()): Promise<string | null> {
  try {
    const at = reminderTime(promo.expiresAt, now);
    if (at === null) return null;
    // Only on a working day, and never while in a meeting or on a day off.
    if (!notifyAllowedAt(new Date(at))) return null;
    if (!(await ensureNotificationPermission())) return null;
    const detail = promo.description ? ` ${promo.description.slice(0, 110)}` : '';
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: `${promo.title} ends tomorrow`,
        body: `Expires ${formatDateTime(new Date(promo.expiresAt))}.${detail}`,
        data: { kind: PROMOTION_REMINDER_KIND, promotionId: promo.id },
        sound: !isMuted(),
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: channelFor(PROMOTION_CHANNEL) },
    });
  } catch {
    return null;
  }
}

export async function cancelPromotionReminder(reminderId: string | null | undefined): Promise<void> {
  if (!reminderId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(reminderId);
  } catch {
    // Already fired or cancelled.
  }
}

/**
 * Makes the phone's scheduled reminders match the saved deals: every live deal
 * with more than a day left has exactly one, finished ones have none. Never
 * asks for permission. Returns the reminder id (or null) for each deal.
 */
export async function syncPromotionReminders(list: Promotion[], now = Date.now(), { rebuild = false }: { rebuild?: boolean } = {}): Promise<Record<string, string | null>> {
  const result: Record<string, string | null> = {};
  try {
    await configureNotifications();
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return result;
    const scheduled = (await Notifications.getAllScheduledNotificationsAsync()).filter((n) => dataOf(n)?.kind === PROMOTION_REMINDER_KIND);
    const byPromotion = new Map<string, Notifications.NotificationRequest[]>();
    for (const n of scheduled) {
      const id = dataOf(n)?.promotionId;
      if (id) byPromotion.set(id, [...(byPromotion.get(id) ?? []), n]);
    }
    const known = new Set(list.map((p) => p.id));
    // Reminders for deals that no longer exist.
    for (const [id, requests] of byPromotion) if (!known.has(id)) await Promise.all(requests.map((n) => cancelPromotionReminder(n.identifier)));

    for (const promo of list) {
      let have = byPromotion.get(promo.id) ?? [];
      // Rebuilding drops the queued one so it is rescheduled with the current sound setting.
      if (rebuild) {
        await Promise.all(have.map((n) => cancelPromotionReminder(n.identifier)));
        have = [];
      }
      const wanted = !isExpired(promo, now) && reminderTime(promo.expiresAt, now) !== null;
      if (!wanted) {
        await Promise.all(have.map((n) => cancelPromotionReminder(n.identifier)));
        result[promo.id] = null;
        continue;
      }
      // Keep one, drop any duplicates.
      const [keep, ...extra] = have;
      await Promise.all(extra.map((n) => cancelPromotionReminder(n.identifier)));
      result[promo.id] = keep ? keep.identifier : await schedulePromotionReminder(promo, now);
    }
  } catch {
    // Reminders are a convenience; the list still works without them.
  }
  return result;
}
