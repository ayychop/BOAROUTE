import * as Notifications from 'expo-notifications';
import { getPref, setPref } from '@/lib/prefs';
import { planCheckoutReminders } from '@/lib/checkout';
import { channelFor, isMuted } from '@/lib/sound-mute';
import { notifyAllowedAt } from '@/lib/work-status';
import { REMINDER_CHANNEL, configureNotifications, ensureNotificationPermission } from './notifications';

const KIND = 'checkout-reminder';
const ASKED_KEY = 'checkout.askedPermission';

async function cancelAll(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => (n.content.data as { kind?: string } | null)?.kind === KIND)
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
}

/**
 * Rebuilds the 3pm and 3:30pm "have you done your check-out?" reminders for the
 * coming working days. Asks for notification permission once; after that it only
 * schedules when permission is already granted. Returns how many were scheduled.
 */
export async function syncCheckoutReminders(opts: { doneToday: boolean; isWorkingDay: (d: Date) => boolean; now?: Date }): Promise<number> {
  await configureNotifications();
  let granted = (await Notifications.getPermissionsAsync()).granted;
  if (!granted && getPref(ASKED_KEY) !== 'true') {
    setPref(ASKED_KEY, 'true');
    granted = await ensureNotificationPermission();
  }
  await cancelAll();
  if (!granted) return 0;

  const times = planCheckoutReminders(opts.now ?? new Date(), opts).filter(notifyAllowedAt);
  for (const at of times) {
    const second = at.getMinutes() === 30;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: second ? 'Last call: end of day check-out' : 'End of day check-out',
        body: second
          ? 'Check-out is due by 4pm. Have you done it? Tap to tick it off and copy your message.'
          : 'Have you finished for the day? Tap to tick it off and copy your WhatsApp message.',
        data: { kind: KIND },
        sound: !isMuted(),
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: channelFor(REMINDER_CHANNEL) },
    });
  }
  return times.length;
}
