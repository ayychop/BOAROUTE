import { useSyncExternalStore } from 'react';
import { SHORTCUTS_PREF, parseShortcutSelection, serialiseShortcutSelection, toggleShortcut } from '@/lib/app-shortcuts';
import { getPref, setPref } from '@/lib/prefs';

let current: string[] | null = null;
const listeners = new Set<() => void>();

function read(): string[] {
  current ??= parseShortcutSelection(getPref(SHORTCUTS_PREF));
  return current;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Switches one app on or off for the Home screen and Screen Saver. */
export function toggleShortcutApp(id: string) {
  current = toggleShortcut(read(), id);
  setPref(SHORTCUTS_PREF, serialiseShortcutSelection(current));
  for (const l of listeners) l();
}

/** Ids of the apps chosen for the Home screen, in catalogue order, kept on the device. */
export function useShortcutSelection(): string[] {
  return useSyncExternalStore(subscribe, read, read);
}
