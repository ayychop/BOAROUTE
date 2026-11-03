import type { Ionicons } from '@expo/vector-icons';

/**
 * The apps on the Screen Saver (and the Home row): up to six, chosen in
 * Me > Screensaver Apps from a list of common apps or from whatever is installed
 * on the phone (work apps such as MCS included). Pure data and selection logic;
 * launching is in services/app-shortcuts.
 */
export type IconName = keyof typeof Ionicons.glyphMap;

export interface ShortcutApp {
  id: string;
  label: string;
  icon: IconName;
  /** Brand colour for the icon. */
  color: string;
  /** Android package. Used to detect and open the app. */
  pkg?: string;
  /** Link that opens the app without the native helper (iOS, Expo Go) or when it cannot see the package. */
  url?: string;
  /** Not a package: the phone's default mail app. */
  special?: 'email';
  /** Picked from the installed apps rather than the built-in list: shows its own icon. */
  custom?: boolean;
}

/** The most apps the Screen Saver has room for. */
export const MAX_SHORTCUTS = 6;

const GOLD = '#E8CF94';

export const SHORTCUT_APPS: readonly ShortcutApp[] = [
  { id: 'waze', label: 'Waze', icon: 'navigate', color: '#33CCFF', pkg: 'com.waze', url: 'waze://' },
  { id: 'gmaps', label: 'Google Maps', icon: 'map', color: '#4C9AFF', pkg: 'com.google.android.apps.maps', url: 'comgooglemaps://' },
  { id: 'spotify', label: 'Spotify', icon: 'musical-notes', color: '#1DB954', pkg: 'com.spotify.music', url: 'spotify:' },
  { id: 'email', label: 'Email', icon: 'mail', color: GOLD, special: 'email' },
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
const BY_PACKAGE = new Map(SHORTCUT_APPS.filter((a) => a.pkg).map((a) => [a.pkg!, a]));

export function shortcutById(id: string): ShortcutApp | undefined {
  return KNOWN.get(id);
}

// ---- Apps picked from the installed list ------------------------------------------------------

const CUSTOM_PREFIX = 'pkg:';
const PACKAGE_RE = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+$/;

/** An Android package name such as "com.mcs.fieldapp". */
export function isPackageName(text: string): boolean {
  const t = text.trim();
  return t.length <= 200 && PACKAGE_RE.test(t);
}

const cleanLabel = (label: string) => label.replace(/\s+/g, ' ').trim().slice(0, 40);

/** A readable name from a package when the phone gave none: "com.mcs.field_app" is "Field app", "com.mcs" is "MCS". */
export function labelFromPackage(pkg: string): string {
  const last = pkg.trim().split('.').pop() ?? pkg;
  const words = last.replace(/[_-]+/g, ' ').trim();
  if (!words) return pkg;
  if (words.length <= 4 && !words.includes(' ')) return words.toUpperCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Any installed app as a shortcut: it keeps its own icon and opens by package name. */
export function customShortcut(pkg: string, label?: string): ShortcutApp {
  const p = pkg.trim();
  return { id: `${CUSTOM_PREFIX}${p}`, label: cleanLabel(label ?? '') || labelFromPackage(p), icon: 'apps', color: GOLD, pkg: p, custom: true };
}

/**
 * The shortcut for an installed package. One we already know (Waze, Outlook, Teams...)
 * resolves to its catalogue entry, so it keeps its brand icon and special hand-off
 * and never appears twice.
 */
export function shortcutForPackage(pkg: string, label?: string): ShortcutApp {
  return BY_PACKAGE.get(pkg.trim()) ?? customShortcut(pkg, label);
}

// ---- Saved choice -----------------------------------------------------------------------------

/** First of each, up to the limit. */
function tidy(apps: Iterable<ShortcutApp | null | undefined>): ShortcutApp[] {
  const seen = new Set<string>();
  const out: ShortcutApp[] = [];
  for (const app of apps) {
    if (!app || seen.has(app.id)) continue;
    seen.add(app.id);
    out.push(app);
    if (out.length === MAX_SHORTCUTS) break;
  }
  return out;
}

function defaults(): ShortcutApp[] {
  return tidy(DEFAULT_SHORTCUTS.map((id) => KNOWN.get(id)));
}

/** A saved entry is a catalogue id ("waze") or, for an installed app, { pkg, label }. */
function fromSaved(item: unknown): ShortcutApp | null {
  if (typeof item === 'string') return KNOWN.get(item) ?? null;
  if (item && typeof item === 'object') {
    const { pkg, label } = item as { pkg?: unknown; label?: unknown };
    if (typeof pkg === 'string' && isPackageName(pkg)) return shortcutForPackage(pkg, typeof label === 'string' ? label : '');
  }
  return null;
}

/**
 * The saved choice, in the order it was picked. Nothing saved means the defaults; a saved
 * empty list means "none". Unknown or damaged entries and repeats are dropped, and only
 * the first six are kept.
 */
export function parseShortcutSelection(raw: string | null | undefined): ShortcutApp[] {
  if (raw == null) return defaults();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults();
    return tidy(parsed.map(fromSaved));
  } catch {
    return defaults();
  }
}

export function serialiseShortcutSelection(selected: readonly ShortcutApp[]): string {
  return JSON.stringify(tidy(selected).map((a) => (a.custom ? { pkg: a.pkg, label: a.label } : a.id)));
}

export function isShortcutSelected(selected: readonly ShortcutApp[], app: ShortcutApp): boolean {
  return selected.some((a) => a.id === app.id);
}

export function shortcutsFull(selected: readonly ShortcutApp[]): boolean {
  return selected.length >= MAX_SHORTCUTS;
}

/**
 * Switches one app on or off. Switching on appends it (the row keeps the order you picked);
 * when every place is taken it changes nothing, and the caller tells the person to
 * remove one first.
 */
export function toggleShortcut(selected: readonly ShortcutApp[], app: ShortcutApp): ShortcutApp[] {
  if (isShortcutSelected(selected, app)) return tidy(selected.filter((a) => a.id !== app.id));
  if (shortcutsFull(selected)) return tidy(selected);
  return tidy([...selected, app]);
}

// ---- Fitting the row ----------------------------------------------------------------------------

/** Space between tiles. */
export const SHORTCUT_GAP = 6;
/** Narrower than this and a tile cannot hold a readable label, so a long row folds into a grid instead. */
export const SHORTCUT_MIN_TILE = 50;
/** Columns used when the row folds. */
const GRID_COLUMNS = 3;

export interface ShortcutLayout {
  /** Tiles per row. */
  columns: number;
  /** Width of one tile (its icon circle plus label). */
  tile: number;
  /** Diameter of the icon circle. */
  circle: number;
}

/**
 * How to lay `count` tiles out in `width` points. Everything sits in one row when each tile
 * stays comfortable (six fit on a normal phone); when it would be cramped (a narrow card, a
 * small phone) the row folds into a grid of three columns instead of squeezing or scrolling.
 * `preferred` is the largest icon circle wanted. Pure, so it can be tested.
 */
export function shortcutLayout(count: number, width: number, preferred: number): ShortcutLayout {
  const maxTile = preferred + 16;
  const n = Math.max(1, count);
  const usable = Math.max(0, width);
  const oneRow = Math.floor((usable - SHORTCUT_GAP * (n - 1)) / n);
  const folds = n > GRID_COLUMNS && oneRow < SHORTCUT_MIN_TILE;
  const columns = folds ? GRID_COLUMNS : n;
  const fit = folds ? Math.floor((usable - SHORTCUT_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS) : oneRow;
  const tile = Math.max(40, Math.min(maxTile, fit));
  return { columns, tile, circle: Math.max(32, Math.min(preferred, tile - 8)) };
}
