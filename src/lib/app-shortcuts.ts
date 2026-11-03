import type { Ionicons } from '@expo/vector-icons';

/**
 * Other apps you can pin to the Home screen (and the Screen Saver) for one-tap
 * access the moment you pull over. Pure data and selection logic; launching
 * is in services/app-shortcuts.
 */
export type IconName = keyof typeof Ionicons.glyphMap;

export interface ShortcutApp {
  id: string;
  label: string;
  icon: IconName;
  /** Brand colour for the icon. */
  color: string;
  /** Android package. Used to detect and open the app; every one must be declared in the module's <queries>. */
  pkg?: string;
  /** Link that opens the app without the native helper (iOS, Expo Go) or when it cannot see the package. */
  url?: string;
  /** Not a package: the phone's default mail app. */
  special?: 'email';
}

export const SHORTCUT_APPS: readonly ShortcutApp[] = [
  { id: 'waze', label: 'Waze', icon: 'navigate', color: '#33CCFF', pkg: 'com.waze', url: 'waze://' },
  { id: 'gmaps', label: 'Google Maps', icon: 'map', color: '#4C9AFF', pkg: 'com.google.android.apps.maps', url: 'comgooglemaps://' },
  { id: 'spotify', label: 'Spotify', icon: 'musical-notes', color: '#1DB954', pkg: 'com.spotify.music', url: 'spotify:' },
  { id: 'email', label: 'Email', icon: 'mail', color: '#E8CF94', special: 'email' },
  { id: 'gmail', label: 'Gmail', icon: 'mail-open', color: '#EA4335', pkg: 'com.google.android.gm', url: 'googlegmail://' },
  { id: 'outlook', label: 'Outlook', icon: 'mail-unread', color: '#2F8BFF', pkg: 'com.microsoft.office.outlook', url: 'ms-outlook://' },
  { id: 'teams', label: 'Teams', icon: 'people', color: '#7B83EB', pkg: 'com.microsoft.teams', url: 'msteams://' },
  { id: 'whatsapp', label: 'WhatsApp', icon: 'logo-whatsapp', color: '#25D366', pkg: 'com.whatsapp', url: 'whatsapp://' },
  { id: 'slack', label: 'Slack', icon: 'chatbubbles', color: '#E01E5A', pkg: 'com.Slack', url: 'slack://' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', color: '#4C9AFF', pkg: 'com.google.android.calendar', url: 'googlecalendar://' },
  { id: 'ytmusic', label: 'YouTube Music', icon: 'musical-note', color: '#FF4E45', pkg: 'com.google.android.apps.youtube.music', url: 'youtubemusic://' },
  { id: 'youtube', label: 'YouTube', icon: 'logo-youtube', color: '#FF3B30', pkg: 'com.google.android.youtube', url: 'youtube://' },
  { id: 'chrome', label: 'Chrome', icon: 'globe', color: '#FBBC05', pkg: 'com.android.chrome', url: 'googlechrome://' },
  { id: 'phone', label: 'Phone', icon: 'call', color: '#4CD07D', url: 'tel:' },
];

export const SHORTCUTS_PREF = 'home.shortcuts';

/** What shows before anything is chosen: the three the Screen Saver always had, plus Google Maps. */
export const DEFAULT_SHORTCUTS: readonly string[] = ['waze', 'gmaps', 'spotify', 'email'];

const KNOWN = new Map(SHORTCUT_APPS.map((a) => [a.id, a]));

export function shortcutById(id: string): ShortcutApp | undefined {
  return KNOWN.get(id);
}

/** Ids in catalogue order, known ones only, once each. */
function tidy(ids: Iterable<string>): string[] {
  const wanted = new Set(ids);
  return SHORTCUT_APPS.filter((a) => wanted.has(a.id)).map((a) => a.id);
}

/**
 * The saved choice. Nothing saved means the defaults; a saved empty list means
 * "none" (the person switched them all off). Unknown or damaged entries are dropped.
 */
export function parseShortcutSelection(raw: string | null | undefined): string[] {
  if (raw == null) return tidy(DEFAULT_SHORTCUTS);
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return tidy(DEFAULT_SHORTCUTS);
    return tidy(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return tidy(DEFAULT_SHORTCUTS);
  }
}

/** Switches one app on or off. The result stays in catalogue order so the row never reshuffles. */
export function toggleShortcut(selected: readonly string[], id: string): string[] {
  if (!KNOWN.has(id)) return tidy(selected);
  return tidy(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
}

export function serialiseShortcutSelection(selected: readonly string[]): string {
  return JSON.stringify(tidy(selected));
}

/** The selected apps as full entries, in order. */
export function selectedShortcuts(selected: readonly string[]): ShortcutApp[] {
  return tidy(selected).map((id) => KNOWN.get(id)!);
}
