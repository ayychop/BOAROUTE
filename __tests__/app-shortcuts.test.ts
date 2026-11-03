import { readFileSync } from 'fs';
import { join } from 'path';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_APPS,
  parseShortcutSelection,
  selectedShortcuts,
  serialiseShortcutSelection,
  shortcutById,
  toggleShortcut,
} from '../src/lib/app-shortcuts';

describe('home screen app shortcuts', () => {
  it('shows the defaults until something is chosen', () => {
    expect(parseShortcutSelection(null)).toEqual(['waze', 'gmaps', 'spotify', 'email']);
    expect(parseShortcutSelection(undefined)).toEqual([...DEFAULT_SHORTCUTS]);
    expect(parseShortcutSelection('{bad')).toEqual([...DEFAULT_SHORTCUTS]);
    expect(parseShortcutSelection('"waze"')).toEqual([...DEFAULT_SHORTCUTS]);
  });

  it('honours an empty choice: everything switched off stays off', () => {
    expect(parseShortcutSelection('[]')).toEqual([]);
    expect(selectedShortcuts([])).toEqual([]);
  });

  it('drops unknown apps and repeats, and keeps catalogue order', () => {
    expect(parseShortcutSelection(JSON.stringify(['spotify', 'nonsense', 'waze', 'waze', 7]))).toEqual(['waze', 'spotify']);
  });

  it('toggles one app without reshuffling the rest', () => {
    let sel = parseShortcutSelection('[]');
    sel = toggleShortcut(sel, 'spotify');
    sel = toggleShortcut(sel, 'waze');
    expect(sel).toEqual(['waze', 'spotify']);
    sel = toggleShortcut(sel, 'gmaps');
    expect(sel).toEqual(['waze', 'gmaps', 'spotify']);
    expect(toggleShortcut(sel, 'waze')).toEqual(['gmaps', 'spotify']);
    expect(toggleShortcut(sel, 'not-an-app')).toEqual(sel);
  });

  it('round-trips through storage', () => {
    const sel = ['waze', 'teams', 'whatsapp'];
    expect(parseShortcutSelection(serialiseShortcutSelection(sel))).toEqual(sel);
  });

  it('resolves selected ids to apps', () => {
    expect(selectedShortcuts(['waze', 'gmaps']).map((a) => a.label)).toEqual(['Waze', 'Google Maps']);
    expect(shortcutById('spotify')?.pkg).toBe('com.spotify.music');
    expect(shortcutById('x')).toBeUndefined();
  });

  it('has a unique id, an icon and a way to open every app', () => {
    const ids = SHORTCUT_APPS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const app of SHORTCUT_APPS) {
      expect(app.icon).toBeTruthy();
      expect(app.pkg || app.url || app.special).toBeTruthy();
    }
    for (const id of ['waze', 'gmaps', 'spotify']) expect(ids).toContain(id);
  });

  it('declares every package in the Android manifest, or Android 11+ hides the app', () => {
    const manifest = readFileSync(join(__dirname, '../modules/boaroute-drive/android/src/main/AndroidManifest.xml'), 'utf8');
    for (const app of SHORTCUT_APPS.filter((a) => a.pkg)) expect(manifest).toContain(`<package android:name="${app.pkg}" />`);
  });
});
