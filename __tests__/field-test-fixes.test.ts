import fs from 'fs';
import path from 'path';
import { NAV_VOICE_WAIT_MS, alertPlaybackFiles } from '../src/lib/voice-alerts';

const root = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('camera alert next to Waze', () => {
  const kotlin = read('modules/boaroute-drive/android/src/main/java/expo/modules/boaroutedrive/BoaRouteDriveModule.kt');
  const index = read('modules/boaroute-drive/index.ts');
  const notes = read('src/services/voice-notes.ts');

  it('plays the chime first, then the voice, when the chime is on and loaded', () => {
    expect(alertPlaybackFiles('voice.mp3', 'chime.wav', true)).toEqual(['chime.wav', 'voice.mp3']);
  });

  it('plays the voice alone when the chime is off or missing', () => {
    expect(alertPlaybackFiles('voice.mp3', 'chime.wav', false)).toEqual(['voice.mp3']);
    expect(alertPlaybackFiles('voice.mp3', null, true)).toEqual(['voice.mp3']);
    expect(alertPlaybackFiles('voice.mp3', undefined, true)).toEqual(['voice.mp3']);
  });

  it('holds back only briefly for Waze, so a warning is never dropped', () => {
    expect(NAV_VOICE_WAIT_MS).toBeGreaterThanOrEqual(1000);
    expect(NAV_VOICE_WAIT_MS).toBeLessThanOrEqual(4000);
    expect(kotlin).toMatch(/MAX_QUIET_WAIT_MS = 4000/);
    // Out of time resolves false; the caller then plays anyway.
    expect(kotlin).toMatch(/SystemClock\.elapsedRealtime\(\) >= deadline -> promise\.resolve\(false\)/);
  });

  it('keeps the ducking navigation-guidance focus and holds ONE focus session across chime and voice', () => {
    expect(kotlin).toContain('AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK');
    expect(kotlin).toContain('USAGE_ASSISTANCE_NAVIGATION_GUIDANCE');
    expect(kotlin).toContain('AsyncFunction("playVoiceSequence")');
    // Moving from the chime to the voice frees the player but not the focus.
    expect(kotlin).toMatch(/queuedIndex\+\+\s+releasePlayer\(\)\s+playCurrent\(attrs\)/);
    // It must NOT take exclusive focus: that would cut Waze off mid-turn.
    expect(kotlin).not.toContain('AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE');
  });

  it('detects another app speaking navigation without counting its own note, and cannot strand a waiting caller', () => {
    expect(kotlin).toContain('activePlaybackConfigurations');
    expect(kotlin).toMatch(/if \(player != null\) return false/);
    expect(kotlin).toContain('private val quietHandler');
    expect(kotlin).toMatch(/quietHandler\.postDelayed/);
  });

  it('is optional in the TypeScript module, so JS works on a phone with an older build', () => {
    expect(index).toMatch(/playVoiceSequence\?\(/);
    expect(index).toMatch(/waitForQuiet\?\(/);
    expect(notes).toMatch(/if \(!BoaRouteDrive\?\.waitForQuiet\) return/);
    expect(notes).toMatch(/files\.length > 1 && BoaRouteDrive\.playVoiceSequence/);
  });

  it('waits for Waze before camera and police alerts, but never before its own turn directions', () => {
    expect(notes).toMatch(/playRecordedNatively[\s\S]*await waitForOtherVoice\(\)/);
    expect(notes).toMatch(/speakDucked\(cuePhrase\(clip\), volume, \{ politely: true \}\)/);
    const guidance = notes.slice(notes.indexOf('export function speakGuidance'));
    expect(guidance).toContain('speakDucked(text, volume)');
    expect(guidance).not.toContain('politely');
  });

  it('has a loud, short, valid chime asset', () => {
    const wav = fs.readFileSync(path.join(root, 'assets/sounds/camera_chime.wav'));
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    const rate = wav.readUInt32LE(24);
    const dataBytes = wav.readUInt32LE(40);
    const seconds = dataBytes / (rate * 2);
    expect(seconds).toBeGreaterThan(0.4);
    expect(seconds).toBeLessThan(1.5);
    let peak = 0;
    for (let i = 44; i + 1 < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
    expect(peak / 32768).toBeGreaterThan(0.8);
    expect(peak / 32768).toBeLessThan(1);
  });

  it('can be switched off in Voice alerts', () => {
    const settings = read('src/app/voice-settings.tsx');
    expect(settings).toContain('CAMERA_CHIME_PREF');
    expect(notes).toMatch(/parseToggle\(getPref\(CAMERA_CHIME_PREF\), true\)/);
  });
});

describe('live route on the map', () => {
  const nav = read('src/app/navigate.tsx');
  const route = read('src/app/(tabs)/route.tsx');

  it('builds polyline coordinates once per route, not once per GPS fix', () => {
    expect(nav).toMatch(/const routeCoords = useMemo\(\(\) => \(option \? option\.geometry\.map\(toCoord\) : \[\]\), \[option\]\)/);
    expect(nav).toMatch(/const otherCoords = useMemo/);
    expect(nav).not.toMatch(/<Polyline[^>]*coordinates=\{[^}]*\.map\(toCoord\)/);
  });

  it('plans through the road-route fallback, but refreshes traffic from the live source only', () => {
    expect(nav).toMatch(/planRoute\(\[origin, \.\.\.req\.to\]\)/);
    expect(route).toContain('planRoute(points)');
    const refresh = nav.slice(nav.indexOf('const REROUTE') > -1 ? nav.indexOf('trip.current = {') : 0);
    expect(refresh).toContain('await fetchRouteOptions([here, ...stops])');
  });

  it('tries live traffic first, then a real road route, then the straight-line estimate', () => {
    const svc = read('src/services/routing.ts');
    expect(svc.indexOf('await fetchRouteOptions(points)')).toBeGreaterThan(-1);
    expect(svc.indexOf('await fetchRouteOptions(points)')).toBeLessThan(svc.indexOf('fetchOsrmLeg(points[i]'));
    expect(svc).toMatch(/buildRouteOptions\(legs, new Date\(\), 'estimate'\)/);
    expect(svc).toMatch(/return live;/);
  });
});

describe('journey memory and landmark search', () => {
  const screen = read('src/app/go-anywhere.tsx');

  it('remembers a journey when it starts and offers recents before anything is typed', () => {
    expect(screen).toContain('saveRecentDestination(');
    expect(screen).toContain('useRecentDestinations()');
    expect(screen).toContain('Recent destinations');
    expect(screen).toContain('removeRecentDestination(r)');
  });

  it('searches landmarks by name instead of insisting on a postcode', () => {
    expect(screen).toContain('searchPlaces(');
    expect(screen).toMatch(/Wembley Stadium, Kilburn Station/);
    expect(screen).not.toMatch(/Try a full UK postcode like/);
    expect(screen).toMatch(/autoCapitalize="words"/);
  });

  it('sends one search per pause in typing, not one per letter', () => {
    expect(screen).toMatch(/SEARCH_DEBOUNCE_MS = \d{3,}/);
    expect(screen).toContain('clearTimeout(timer)');
  });

  it('place-search is self-contained so the Supabase Dashboard editor can deploy it', () => {
    const fn = read('supabase/functions/place-search/index.ts');
    // No import statements of any kind (the dashboard cannot resolve ../_shared/*).
    expect(fn).not.toMatch(/^\s*import\s/m);
    expect(fn).not.toMatch(/from\s+['"]/);
    expect(fn).not.toMatch(/['"][^'"\n]*_shared[^'"\n]*['"]/);
    expect(fn).not.toMatch(/\bimport\(|\brequire\(/);
    expect(fn).toContain('Deno.serve(');
  });

  it('the inlined place helpers stay identical to _shared/places.ts (the copy the app and tests use)', () => {
    const fn = read('supabase/functions/place-search/index.ts');
    const shared = read('supabase/functions/_shared/places.ts');
    const body = (s: string) => s.replace(/^export /gm, '').trim();
    const sharedBody = body(shared.slice(shared.indexOf('/** One place')));
    const start = fn.indexOf('/** One place');
    const end = fn.indexOf('// ---------------------------------------------------------------------------\n// Handler');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(body(fn.slice(start, end))).toBe(sharedBody);
  });

  it('keeps the Google key on the server', () => {
    const fn = read('supabase/functions/place-search/index.ts');
    expect(fn).toContain("Deno.env.get('GOOGLE_MAPS_API_KEY')");
    expect(fn).toContain('requireUser');
    const client = read('src/services/places.ts');
    expect(client).not.toMatch(/places\.googleapis\.com/);
    expect(client).not.toMatch(/AIza/);
  });
});

describe('screensaver', () => {
  const saver = read('src/app/drive-mode.tsx');

  it('makes the crest the pulsing centrepiece with Reanimated, and holds still for Reduce Motion', () => {
    expect(saver).toContain('function Crest(');
    expect(saver).toMatch(/withRepeat\(withTiming\(1, \{ duration: 3200, easing: Easing\.inOut\(Easing\.sin\) \}\), -1, true\)/);
    expect(saver).toContain('useReducedMotion()');
    expect(saver).toMatch(/if \(reduced\) return/);
    expect(saver).toContain('<BRLogo size={size} animated glow />');
  });

  it('centres every piece of text on the one axis', () => {
    expect(saver).toMatch(/clock\} align="center"|style=\{styles\.clock\} align="center"/);
    expect(saver).toMatch(/styles\.date/);
    expect(saver).not.toMatch(/BOA ROUTE · Drive mode/);
  });

  it('uses your chosen apps instead of a fixed three', () => {
    expect(saver).toContain('<AppShortcutBar dark centered max={MAX_SHORTCUTS}');
    expect(saver).not.toMatch(/openSpotify|openEmail/);
  });

  it('never ignores a tap on Clock In: it opens the store picker, or says to contact admin', () => {
    expect(saver).toContain('clockTapAction(state, myStores.length)');
    expect(saver).toMatch(/case 'no-stores':[\s\S]*Alert\.alert\(NO_STORES_TITLE, NO_STORES_MESSAGE\)/);
    expect(saver).toMatch(/case 'pick-store':[\s\S]*router\.push\(\{ pathname: '\/pick-store'/);
    // The old dead end: a bare haptic and nothing else for "no store chosen".
    expect(saver).not.toMatch(/state\.kind === 'pick'\) return Haptics/);
  });

  it('keeps the chosen store in one place (the route params) so the chips and the picker agree', () => {
    expect(saver).not.toMatch(/useState<string \| null>\(params\.storeId/);
    expect(saver).toContain("router.setParams({ storeId: s.id })");
    expect(saver).toContain("router.setParams({ storeId: '' })");
    expect(saver).toContain('(params.storeId || null)');
    const picker = read('src/app/pick-store.tsx');
    expect(picker).toContain("router.dismissTo({ pathname: '/drive-mode', params: { storeId } })");
  });

  it('offers only the stores on this profile, on the chips and in the picker', () => {
    expect(saver).toContain('nearestStores(here, myStores, 6)');
    expect(saver).not.toMatch(/myStores\.length \? myStores : stores/);
    expect(read('src/app/pick-store.tsx')).toContain('pickableStores(here, myStores, query)');
  });

  it('shows the whole store name on the chips: wraps and shrinks instead of cutting it off', () => {
    expect(saver).not.toMatch(/maxWidth: 180/);
    expect(saver).toMatch(/numberOfLines=\{3\} adjustsFontSizeToFit minimumFontScale=\{0\.8\}/);
    expect(saver).toContain('width: chipWidth');
    // The line under Clock In (the store name) may take two lines.
    expect(saver).toMatch(/numberOfLines=\{2\} style=\{\{ color: subColor/);
  });
});

describe('screensaver spacing', () => {
  const saver = read('src/app/drive-mode.tsx');

  it('sizes the logo from the space the dock really leaves, so the date and time are never covered', () => {
    expect(saver).toContain('crestLogoSize(crestCellH, logoCap)');
    expect(saver).toMatch(/onLayout=\{\(e\) => \{[\s\S]*setCrestCellH/);
    // The old guess from screen height alone is gone.
    expect(saver).not.toMatch(/height \* 0\.33/);
  });

  it('keeps the clock and date at the sizes the layout maths assumes, whatever the system font size', () => {
    expect(saver).toMatch(/clock: \{[^}]*lineHeight: 66/);
    expect(saver).toMatch(/date: \{[^}]*lineHeight: 14/);
    expect(saver).toMatch(/divider: \{[^}]*marginTop: 6, marginBottom: 14/);
    expect(saver).toMatch(/styles\.clock\} align="center" accessibilityRole="header" maxFontSizeMultiplier=\{1\}/);
    expect(saver).toMatch(/styles\.date\} maxFontSizeMultiplier=\{1\}/);
    // 21 divider + 66 time + 18 date (4 above, 14 line) fit inside the reserved block.
    const { CREST_TEXT_BLOCK } = require('../src/lib/drive-mode');
    expect(CREST_TEXT_BLOCK).toBeGreaterThanOrEqual(21 + 66 + 18);
  });

  it('adds breathing room above the dock', () => {
    expect(saver).toMatch(/dock: \{[^}]*marginTop: 12/);
  });
});

describe('screensaver apps settings', () => {
  const screen = read('src/app/screensaver-apps.tsx');
  const kotlin = read('modules/boaroute-drive/android/src/main/java/expo/modules/boaroutedrive/BoaRouteDriveModule.kt');
  const index = read('modules/boaroute-drive/index.ts');

  it('is called Screensaver Apps, lists installed apps, and caps the choice at the shortcut limit', () => {
    expect(screen).toContain('title="Screensaver Apps"');
    expect(screen).toContain('loadInstalledApps()');
    expect(screen).toContain('MAX_SHORTCUTS');
    expect(screen).toContain("toggleShortcutApp(app)");
  });

  it('lists installed apps through the app\'s own native module, not a new dependency', () => {
    expect(kotlin).toContain('AsyncFunction("getInstalledApps")');
    expect(kotlin).toContain('Intent.CATEGORY_LAUNCHER');
    expect(kotlin).toContain('AsyncFunction("getAppIcon")');
    expect(index).toMatch(/getInstalledApps\?\(\)/);
    expect(index).toMatch(/getAppIcon\?\(/);
    const pkg = JSON.parse(read('package.json'));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })).not.toContain('react-native-device-info');
  });

  it('guards the native calls so an older build keeps working', () => {
    const svc = read('src/services/installed-apps.ts');
    expect(svc).toContain("typeof BoaRouteDrive?.getInstalledApps === 'function'");
    expect(svc).toContain("typeof BoaRouteDrive?.getAppIcon !== 'function'");
  });

  it('shows an installed app\'s own icon on the Screen Saver tiles', () => {
    expect(read('src/components/AppShortcutBar.tsx')).toContain('<AppIcon app={app}');
    expect(read('src/components/AppIcon.tsx')).toContain('data:image/png;base64,');
  });
});

describe('new screens are wired in', () => {
  const layout = read('src/app/_layout.tsx');
  const home = read('src/app/(tabs)/index.tsx');
  const me = read('src/app/(tabs)/profile.tsx');

  it('registers Promotions, the promotion form, Screensaver Apps and the store picker', () => {
    for (const name of ['promotions', 'promotion-edit', 'screensaver-apps', 'pick-store']) {
      expect(layout).toContain(`<Stack.Screen name="${name}"`);
      expect(fs.existsSync(path.join(root, 'src/app', `${name}.tsx`))).toBe(true);
    }
  });

  it('shows the quick apps and a Promotions tile on Home, and links both from Me', () => {
    expect(home).toContain('<AppShortcutBar />');
    expect(home).toContain("router.push('/promotions')");
    expect(me).toContain('href="/screensaver-apps"');
    expect(me).toContain('label="Screensaver Apps"');
    expect(me).toContain('href="/promotions"');
  });

  it('keeps Promotions black and gold in every ambiance', () => {
    expect(read('src/app/promotions.tsx')).toContain('<NoirScope>');
    expect(read('src/app/promotion-edit.tsx')).toContain('<NoirScope>');
  });

  it('counts down live and schedules the reminder 24 hours ahead', () => {
    expect(read('src/components/PromotionCountdown.tsx')).toContain('useNow(1000)');
    const svc = read('src/services/promotion-reminders.ts');
    expect(svc).toContain('SchedulableTriggerInputTypes.DATE');
    expect(svc).toContain('reminderTime(promo.expiresAt, now)');
    expect(read('src/lib/promotions.ts')).toMatch(/REMINDER_LEAD_MS = DAY/);
  });
});

describe('six apps on the screensaver', () => {
  it('lets the bar lay itself out from its real width, with no scrolling strip', () => {
    const bar = read('src/components/AppShortcutBar.tsx');
    expect(bar).toContain('shortcutLayout(apps.length');
    expect(bar).toContain('onLayout={onLayout}');
    expect(bar).not.toContain('ScrollView');
    // Measures an outer box that does not depend on its own content (no feedback loop).
    expect(bar).toMatch(/width: '100%'[^}]*opacity: measured/);
  });

  it('shows six slots in settings', () => {
    expect(read('src/app/screensaver-apps.tsx')).toContain('Array.from({ length: MAX_SHORTCUTS }');
  });
});

describe('promotions: any number of deals per brand', () => {
  it('has no per-brand or per-title check anywhere in the save path', () => {
    const lib = read('src/lib/promotions.ts');
    const hook = read('src/hooks/usePromotions.ts');
    // The only thing that identifies a deal is its id.
    expect(lib).toMatch(/const exists = list\.some\(\(p\) => p\.id === promo\.id\)/);
    expect(hook).not.toMatch(/\.title ===|brand ===|\.some\(\(p\) => p\.(title|brand)/);
    expect(hook).toContain('id: existing?.id ?? newPromotionId()');
  });

  it('offers a brand field, a brand filter and an add-another shortcut', () => {
    const form = read('src/app/promotion-edit.tsx');
    expect(form).toContain('label="Brand"');
    expect(form).toContain('Add as many deals for one brand as you like.');
    const list = read('src/app/promotions.tsx');
    expect(list).toContain('promotionBrands(list)');
    expect(list).toContain('filterByBrand(list, brandFilter)');
    expect(list).toContain('Add another ${filterBrandName} deal');
  });
});
