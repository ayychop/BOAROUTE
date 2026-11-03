import { readFileSync } from 'fs';
import { join } from 'path';
import {
  DEFAULT_SHORTCUTS,
  MAX_SHORTCUTS,
  SHORTCUT_APPS,
  customShortcut,
  isPackageName,
  isShortcutSelected,
  labelFromPackage,
  parseShortcutSelection,
  serialiseShortcutSelection,
  SHORTCUT_GAP,
  SHORTCUT_MIN_TILE,
  shortcutById,
  shortcutForPackage,
  shortcutLayout,
  shortcutsFull,
  toggleShortcut,
} from '../src/lib/app-shortcuts';

const ids = (apps: { id: string }[]) => apps.map((a) => a.id);
const mcs = customShortcut('com.mcs.field', 'MCS');

describe('screensaver apps', () => {
  it('shows the defaults until something is chosen', () => {
    expect(ids(parseShortcutSelection(null))).toEqual(['waze', 'gmaps', 'spotify', 'email']);
    expect(ids(parseShortcutSelection(undefined))).toEqual([...DEFAULT_SHORTCUTS]);
    expect(ids(parseShortcutSelection('{bad'))).toEqual([...DEFAULT_SHORTCUTS]);
    expect(ids(parseShortcutSelection('"waze"'))).toEqual([...DEFAULT_SHORTCUTS]);
  });

  it('honours an empty choice: everything switched off stays off', () => {
    expect(parseShortcutSelection('[]')).toEqual([]);
  });

  it('holds six apps, in the order they were picked', () => {
    expect(MAX_SHORTCUTS).toBe(6);
    expect(ids(parseShortcutSelection(JSON.stringify(['spotify', 'waze', 'teams'])))).toEqual(['spotify', 'waze', 'teams']);
    expect(parseShortcutSelection(JSON.stringify(['waze', 'gmaps', 'spotify', 'email', 'teams', 'slack']))).toHaveLength(6);
    // Anything past the sixth is ignored.
    expect(parseShortcutSelection(JSON.stringify(['waze', 'gmaps', 'spotify', 'email', 'teams', 'slack', 'chrome', 'phone']))).toHaveLength(6);
  });

  it('drops unknown apps, repeats and junk', () => {
    const raw = JSON.stringify(['spotify', 'nonsense', 'waze', 'waze', 7, null, { pkg: 'not a package' }, { pkg: 5 }]);
    expect(ids(parseShortcutSelection(raw))).toEqual(['spotify', 'waze']);
  });

  it('adds up to six, refuses a seventh, and removes freely', () => {
    let sel = parseShortcutSelection('[]');
    for (const id of ['waze', 'gmaps', 'spotify', 'teams', 'whatsapp']) sel = toggleShortcut(sel, shortcutById(id)!);
    // Still room: MCS goes in as the sixth, beside the built-in ones.
    expect(shortcutsFull(sel)).toBe(false);
    sel = toggleShortcut(sel, mcs);
    expect(ids(sel)).toEqual(['waze', 'gmaps', 'spotify', 'teams', 'whatsapp', 'pkg:com.mcs.field']);
    expect(shortcutsFull(sel)).toBe(true);
    // A seventh changes nothing.
    expect(ids(toggleShortcut(sel, shortcutById('slack')!))).toEqual(ids(sel));
    // Removing frees a place, and the new one goes last.
    const removed = toggleShortcut(sel, shortcutById('gmaps')!);
    expect(ids(removed)).toEqual(['waze', 'spotify', 'teams', 'whatsapp', 'pkg:com.mcs.field']);
    expect(ids(toggleShortcut(removed, shortcutById('slack')!)).at(-1)).toBe('slack');
  });

  it('knows what is selected', () => {
    const sel = [shortcutById('waze')!, mcs];
    expect(isShortcutSelected(sel, shortcutById('waze')!)).toBe(true);
    expect(isShortcutSelected(sel, customShortcut('com.mcs.field', 'anything'))).toBe(true);
    expect(isShortcutSelected(sel, shortcutById('teams')!)).toBe(false);
  });
});

describe('work apps picked from the installed list (MCS)', () => {
  it('turns any package into a shortcut that opens by package name', () => {
    expect(mcs).toMatchObject({ id: 'pkg:com.mcs.field', label: 'MCS', pkg: 'com.mcs.field', custom: true });
    expect(mcs.url).toBeUndefined();
  });

  it('keeps the name the phone gave it, tidied', () => {
    expect(customShortcut('com.x.y', '  My   Work  App ').label).toBe('My Work App');
    expect(customShortcut('com.x.y', 'a'.repeat(100)).label).toHaveLength(40);
  });

  it('makes a readable name when the phone gave none', () => {
    expect(labelFromPackage('com.company.mcs')).toBe('MCS');
    expect(labelFromPackage('com.company.field_app')).toBe('Field app');
    expect(labelFromPackage('com.company.fieldservice')).toBe('Fieldservice');
    expect(customShortcut('com.company.mcs').label).toBe('MCS');
  });

  it('resolves a package we already know to its built-in entry, so Outlook is never listed twice', () => {
    const outlook = shortcutForPackage('com.microsoft.office.outlook', 'Outlook (work)');
    expect(outlook.id).toBe('outlook');
    expect(outlook.custom).toBeUndefined();
    expect(shortcutForPackage('com.waze', 'Waze').id).toBe('waze');
    expect(shortcutForPackage('com.mcs.field', 'MCS').custom).toBe(true);
  });

  it('validates package names', () => {
    for (const ok of ['com.mcs.field', 'uk.co.company.app', 'com.Slack', 'com.a_b.c1']) expect(isPackageName(ok)).toBe(true);
    for (const bad of ['', 'mcs', 'com.', '.com.x', 'com..x', 'com.x y', 'com.x/y', '1com.x', 'x'.repeat(201) + '.y']) expect(isPackageName(bad)).toBe(false);
    expect(isPackageName('  com.mcs.field  ')).toBe(true);
  });

  it('keeps an installed app across a restart, beside the built-in ones', () => {
    const sel = [shortcutById('waze')!, mcs, shortcutById('teams')!];
    const back = parseShortcutSelection(serialiseShortcutSelection(sel));
    expect(ids(back)).toEqual(['waze', 'pkg:com.mcs.field', 'teams']);
    expect(back[1]).toMatchObject({ label: 'MCS', pkg: 'com.mcs.field', custom: true });
  });

  it('keeps a four-app choice made before the limit was raised, untouched', () => {
    const four = ['waze', 'outlook', 'teams', 'whatsapp'];
    expect(ids(parseShortcutSelection(JSON.stringify(four)))).toEqual(four);
    expect(serialiseShortcutSelection(parseShortcutSelection(JSON.stringify(four)))).toBe(JSON.stringify(four));
  });

  it('still reads the older saved format (a plain list of ids)', () => {
    expect(ids(parseShortcutSelection('["waze","outlook","teams","whatsapp"]'))).toEqual(['waze', 'outlook', 'teams', 'whatsapp']);
  });

  it('saves built-in apps as ids and installed apps as package and name only', () => {
    expect(JSON.parse(serialiseShortcutSelection([shortcutById('waze')!, mcs]))).toEqual(['waze', { pkg: 'com.mcs.field', label: 'MCS' }]);
  });
});

describe('the built-in list', () => {
  it('has a unique id, an icon and a way to open every app', () => {
    const all = SHORTCUT_APPS.map((a) => a.id);
    expect(new Set(all).size).toBe(all.length);
    for (const app of SHORTCUT_APPS) {
      expect(app.icon).toBeTruthy();
      expect(app.pkg || app.url || app.special).toBeTruthy();
    }
    for (const id of ['waze', 'gmaps', 'spotify', 'outlook', 'teams', 'whatsapp']) expect(all).toContain(id);
  });

  it('declares every package in the Android manifest, and asks to see launchable apps', () => {
    const manifest = readFileSync(join(__dirname, '../modules/boaroute-drive/android/src/main/AndroidManifest.xml'), 'utf8');
    for (const app of SHORTCUT_APPS.filter((a) => a.pkg)) expect(manifest).toContain(`<package android:name="${app.pkg}" />`);
    // Lists and opens any app with a launcher icon (MCS and the like) without the QUERY_ALL_PACKAGES permission.
    expect(manifest).toMatch(/<action android:name="android\.intent\.action\.MAIN" \/>\s*<category android:name="android\.intent\.category\.LAUNCHER" \/>/);
    expect(manifest).not.toMatch(/<uses-permission[^>]*QUERY_ALL_PACKAGES/);
  });
});

describe('fitting six apps on the screen', () => {
  it('puts six in one row on a normal phone, with real room for each', () => {
    // A 393 wide phone minus the dock margins: the real Screen Saver case.
    for (const width of [353, 360, 390, 412]) {
      const l = shortcutLayout(6, width, 54);
      expect(l.columns).toBe(6);
      expect(l.tile).toBeGreaterThanOrEqual(SHORTCUT_MIN_TILE);
      expect(l.circle).toBeGreaterThanOrEqual(40);
      // The row never spills past the space it was given.
      expect(l.columns * l.tile + (l.columns - 1) * SHORTCUT_GAP).toBeLessThanOrEqual(width);
    }
  });

  it('folds into a tidy 3 by 2 grid when a row would be cramped, instead of squeezing', () => {
    for (const width of [250, 280, 300, 320]) {
      const l = shortcutLayout(6, width, 54);
      expect(l.columns).toBe(3);
      expect(l.tile).toBeGreaterThanOrEqual(SHORTCUT_MIN_TILE);
      expect(l.columns * l.tile + (l.columns - 1) * SHORTCUT_GAP).toBeLessThanOrEqual(width);
    }
    // 5 apps fold to 3 + 2 once a row would give each under the minimum, and stay in one row while it still fits.
    expect(shortcutLayout(5, 260, 54).columns).toBe(3);
    expect(shortcutLayout(5, 280, 54).columns).toBe(5);
  });

  it('keeps few apps big and never wider than wanted', () => {
    for (const n of [1, 2, 3, 4]) {
      const l = shortcutLayout(n, 353, 54);
      expect(l.columns).toBe(n);
      expect(l.tile).toBeLessThanOrEqual(54 + 16);
      expect(l.circle).toBeLessThanOrEqual(54);
    }
  });

  it('copes with nothing measured yet', () => {
    expect(shortcutLayout(0, 0, 54).columns).toBe(1);
    expect(shortcutLayout(6, 0, 54).tile).toBeGreaterThanOrEqual(40);
  });
});
