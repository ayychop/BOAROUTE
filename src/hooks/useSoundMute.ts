import { useCallback } from 'react';
import { useRebuildNotifications } from '@/hooks/useRebuildNotifications';
import { isMuted, setMuted, useSoundMuted } from '@/lib/sound-mute';
import { stopVoiceNotes } from '@/services/voice-notes';

/**
 * The mute switch plus everything that has to change with it. Reminders that are
 * already queued keep the sound they were scheduled with, so flipping the switch
 * rebuilds them, and anything speaking or playing stops straight away.
 */
export function useSoundMute() {
  const muted = useSoundMuted();
  const rebuild = useRebuildNotifications();

  const setSoundMuted = useCallback(
    async (next: boolean) => {
      if (isMuted() === next) return;
      setMuted(next);
      if (next) stopVoiceNotes();
      await rebuild();
    },
    [rebuild],
  );

  return { muted, setSoundMuted };
}
