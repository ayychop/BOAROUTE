import { useSyncExternalStore } from 'react';
import { getPref, setPref } from './prefs';

/**
 * One switch that silences every sound the app makes: notification sounds, the
 * clock-out alarm chime, camera and police voice alerts, turn-by-turn speech and
 * the expense celebration. Notifications still appear and the phone still
 * vibrates; only the sound goes. Stored on the device.
 */
const KEY = 'sound.muted';

const listeners = new Set<() => void>();
let cached: boolean | null = null;

export function isMuted(): boolean {
  if (cached === null) cached = getPref(KEY) === 'true';
  return cached;
}

export function setMuted(muted: boolean): void {
  cached = muted;
  setPref(KEY, muted ? 'true' : null);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Re-renders the component whenever the mute switch changes. */
export function useSoundMuted(): boolean {
  return useSyncExternalStore(subscribe, isMuted, isMuted);
}

/**
 * Android fixes a notification channel's sound when it is created, so muted
 * notifications go out on a silent twin of each channel.
 */
export const SILENT_SUFFIX = '-silent';

export function channelFor(id: string, muted = isMuted()): string {
  return muted ? `${id}${SILENT_SUFFIX}` : id;
}
