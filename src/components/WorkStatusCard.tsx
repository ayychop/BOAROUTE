import * as Notifications from 'expo-notifications';
import { useCallback } from 'react';
import { View } from 'react-native';
import { Segmented } from '@/components/controls';
import { GlassCard } from '@/components/GlassCard';
import { Txt } from '@/components/Txt';
import { useRebuildNotifications } from '@/hooks/useRebuildNotifications';
import { setWorkStatus, useWorkStatus, workStatus, type WorkStatus } from '@/lib/work-status';

const CAPTION: Record<WorkStatus, string> = {
  working: 'Reminders and alerts arrive on your working days.',
  meeting: 'In a meeting: no notifications at all until you switch back to Working.',
  dayoff: 'Day off today: no notifications until tomorrow.',
};

/** Working, In a meeting, or Day off. The last two silence every notification until cleared. */
export function WorkStatusCard() {
  const status = useWorkStatus();
  const rebuild = useRebuildNotifications();

  const choose = useCallback(
    async (next: WorkStatus) => {
      if (next === workStatus()) return;
      setWorkStatus(next);
      // Anything already on screen goes too; the queued ones are rebuilt under the new rules.
      if (next !== 'working') Notifications.dismissAllNotificationsAsync().catch(() => {});
      await rebuild();
    },
    [rebuild],
  );

  return (
    <GlassCard glow={status === 'working' ? false : 'gold'} animateIn={false}>
      <View style={{ gap: 8 }}>
        <Segmented
          options={[
            { value: 'working', label: 'Working', icon: 'briefcase' },
            { value: 'meeting', label: 'Meeting', icon: 'people' },
            { value: 'dayoff', label: 'Day off', icon: 'moon' },
          ]}
          value={status}
          onChange={choose}
        />
        <Txt variant="caption" tone={status === 'working' ? 'faint' : 'gold'}>
          {CAPTION[status]}
        </Txt>
      </View>
    </GlassCard>
  );
}
