import { useSyncExternalStore } from 'react';
import { SHORTCUTS_PREF, parseShortcutSelection, serialiseShortcutSelection, shortcutsFull, toggleShortcut, isShortcutSelected, type ShortcutApp } from '@/lib/app-shortcuts';
import { getPref, setPref } from '@/lib/prefs';

let current: ShortcutApp[] | null = null;
const listeners = new Set<() => void>();

function read(): ShortcutApp[] {
  current ??= parseShortcutSelection(getPref(SHORTCUTS_PREF));
  return current;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * Switches one app on or off for the Screen Saver and Home. Returns what happened:
 * "full" means all four places were taken and nothing changed.
 */
export function toggleShortcutApp(app: ShortcutApp): 'added' | 'removed' | 'full' {
  const before = read();
  if (!isShortcutSelected(before, app) && shortcutsFull(before)) return 'full';
  current = toggleShortcut(before, app);
  setPref(SHORTCUTS_PREF, serialiseShortcutSelection(current));
  for (const l of listeners) l();
  return isShortcutSelected(current, app) ? 'added' : 'removed';
}

/** The apps chosen for the Screen Saver and Home (up to four), in the order picked, kept on the device. */
export function useShortcutSelection(): ShortcutApp[] {
  return useSyncExternalStore(subscribe, read, read);
}
