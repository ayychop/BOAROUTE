import { useCallback } from 'react';
import { getAllPromotions, updateReminderIds } from '@/hooks/usePromotions';
import { visitAlarmMinutes } from '@/lib/visit-timer';
import { useAuth } from '@/providers/AuthProvider';
import { useData } from '@/providers/DataProvider';
import { syncEventReminders } from '@/services/notifications';
import { syncPromotionReminders } from '@/services/promotion-reminders';
import { scheduleVisitAlarm } from '@/services/visit-alarm';

/**
 * Re-schedules everything that is queued: event reminders, promotion reminders
 * and the clock-out alarm of a visit in progress. Queued notifications keep the
 * sound and the rules they were scheduled with, so this runs whenever those
 * change (mute switch, meeting, day off). The check-out reminders rebuild
 * themselves from the Home card.
 */
export function useRebuildNotifications() {
  const { events, activeVisit, stores } = useData();
  const { userRole } = useAuth();

  return useCallback(async () => {
    const name = activeVisit ? stores.find((s) => s.id === activeVisit.storeId)?.name ?? 'Your store' : '';
    await Promise.all([
      syncEventReminders(events).catch(() => {}),
      syncPromotionReminders(getAllPromotions(), Date.now(), { rebuild: true })
        .then((ids) => updateReminderIds(ids))
        .catch(() => {}),
      activeVisit && !activeVisit.alarmSilenced ? scheduleVisitAlarm(name, activeVisit.storeId, activeVisit.startedAt, visitAlarmMinutes(userRole)).catch(() => false) : undefined,
    ]);
  }, [events, activeVisit, stores, userRole]);
}
