import fs from 'fs';
import path from 'path';
import { DASHBOARD_PLATE, DASHBOARD_PLATE_FILL, dashboardPlateHeight } from '../src/lib/preferences';
import { assessTraffic, followsLine, MIN_SAVING_S, TRAFFIC_REFRESH_MS } from '../src/lib/traffic-refresh';

const root = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

// A straight road heading north, 0.001 deg of latitude is about 111 m.
const road = (lngOffset = 0, points = 40): [number, number][] => Array.from({ length: points }, (_, i) => [-0.12 + lngOffset, 51.5 + i * 0.001]);

describe('dashboard plate', () => {
  const plate = read('src/components/NumberPlate.tsx');
  const home = read('src/app/(tabs)/index.tsx');

  it('is a fixed 26 plate that does not read the database or profile', () => {
    expect(DASHBOARD_PLATE).toBe('KM26 MLL');
    expect(plate).toContain('text={DASHBOARD_PLATE}');
    expect(home).toContain('<DashboardPlate />');
    expect(home).not.toMatch(/displayPlate/);
  });

  it('sits above the mileage counter', () => {
    expect(home.indexOf('<DashboardPlate />')).toBeGreaterThan(-1);
    expect(home.indexOf('<DashboardPlate />')).toBeLessThan(home.indexOf('<Odometer value'));
  });

  it('stretches to the card width within limits and is never tiny', () => {
    expect(dashboardPlateHeight(0)).toBeGreaterThanOrEqual(48);
    expect(dashboardPlateHeight(NaN)).toBeGreaterThanOrEqual(48);
    expect(dashboardPlateHeight(200)).toBeGreaterThanOrEqual(48);
    // A 330 px wide card gets a plate about 86% of its width.
    const h = dashboardPlateHeight(330);
    expect(h * 4.4).toBeCloseTo(330 * DASHBOARD_PLATE_FILL, 0);
    expect(dashboardPlateHeight(2000)).toBeLessThanOrEqual(96);
  });
});

describe('camera voice note audio profile', () => {
  const kotlin = read('modules/boaroute-drive/android/src/main/java/expo/modules/boaroutedrive/BoaRouteDriveModule.kt');
  const notes = read('src/services/voice-notes.ts');

  it('plays on the navigation guidance stream with a ducking focus request', () => {
    expect(kotlin).toContain('AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE');
    expect(kotlin).toContain('AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK');
  });

  it('plays the recorded clip at full gain, whatever the volume slider says', () => {
    expect(notes).toMatch(/recorded \? CAMERA_CLIP_VOLUME : voiceVolume\(\)/);
  });

  it('has no passing logic left', () => {
    expect(notes).not.toMatch(/passing/i);
  });

  it('is gated by the camera toggle, which test buttons can bypass with force', () => {
    expect(notes).toMatch(/!force && !\(clip === 'camera_approaching' \? cameraAlertsOn\(\) : policeAlertsOn\(\)\)/);
  });
});

describe('Waze hand-off', () => {
  const drive = read('src/services/drive.ts');
  const watch = read('src/services/hazard-watch.ts');

  it('starts the foreground service before opening Waze', () => {
    const start = drive.indexOf('startHazardWatch(');
    const open = drive.indexOf('openWaze(to);');
    expect(start).toBeGreaterThan(-1);
    expect(open).toBeGreaterThan(start);
  });

  it('needs only normal location permission, not "all the time"', () => {
    expect(watch).toContain('getForegroundPermissionsAsync');
    expect(watch).not.toContain('requestBackgroundPermissionsAsync');
    expect(watch).toMatch(/foregroundService: \{/);
  });
});

describe('road closures and traffic', () => {
  const fn = read('supabase/functions/route-options/index.ts');

  it('asks Google for traffic-aware optimal routes, never traffic-unaware', () => {
    expect(fn).toContain("routingPreference: 'TRAFFIC_AWARE_OPTIMAL'");
    expect(fn).not.toMatch(/routingPreference:\s*'(?!TRAFFIC_AWARE_OPTIMAL')/);
    expect(fn).toContain('computeAlternativeRoutes: true');
  });

  it('refreshes live traffic every few minutes while navigating', () => {
    expect(TRAFFIC_REFRESH_MS).toBe(180_000);
    expect(read('src/app/navigate.tsx')).toContain('TRAFFIC_REFRESH_MS');
  });
});

describe('assessTraffic', () => {
  const current = road(0);
  const detour = road(0.01); // a parallel road about 700 m away
  const sameRoute = { geometry: current, durationS: 1800 };

  it('recognises the same road and a different one', () => {
    expect(followsLine(road(0), current)).toBe(true);
    expect(followsLine(road(0.0002), current)).toBe(true);
    expect(followsLine(detour, current)).toBe(false);
  });

  it('keeps going when the current road is still the preferred route', () => {
    expect(assessTraffic(current, 4000, [sameRoute, { geometry: detour, durationS: 1700 }], sameRoute)).toEqual({ action: 'keep' });
  });

  it('switches when a clearly quicker route exists', () => {
    const quicker = { geometry: detour, durationS: 1800 - 400 };
    const verdict = assessTraffic(current, 4000, [sameRoute, quicker], quicker);
    expect(verdict).toEqual({ action: 'switch', reason: 'faster', savingS: 400 });
  });

  it('does not flip for a small gain', () => {
    const marginal = { geometry: detour, durationS: 1800 - (MIN_SAVING_S - 30) };
    expect(assessTraffic(current, 4000, [sameRoute, marginal], marginal)).toEqual({ action: 'keep' });
    // Enough seconds, but under 10% of a long drive.
    const longSame = { geometry: current, durationS: 7200 };
    const slightlyQuicker = { geometry: detour, durationS: 7200 - 300 };
    expect(assessTraffic(current, 4000, [longSame, slightlyQuicker], slightlyQuicker)).toEqual({ action: 'keep' });
  });

  it('moves the driver when their road has dropped out of the live options (closure)', () => {
    const other = { geometry: detour, durationS: 2600 };
    expect(assessTraffic(current, 4000, [other], other)).toEqual({ action: 'switch', reason: 'unavailable' });
  });

  it('leaves the driver alone close to the end, or with nothing to compare', () => {
    const other = { geometry: detour, durationS: 60 };
    expect(assessTraffic(current, 300, [other], other)).toEqual({ action: 'keep' });
    expect(assessTraffic(current, 4000, [], null)).toEqual({ action: 'keep' });
  });
});

describe('Google Routes refusal diagnostics', () => {
  // Real shapes of Routes API error bodies.
  const refusal = (httpStatus: number, status: string, reason: string, message: string, metadata: Record<string, string> = {}) => ({
    httpStatus,
    body: { error: { code: httpStatus, status, message, details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com', metadata }] } },
  });
  // Loaded lazily so a failure here names the helper rather than breaking the whole file.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { describeGoogleError } = require('../supabase/functions/_shared/route-analysis');

  it('names Routes API not enabled', () => {
    const r = refusal(403, 'PERMISSION_DENIED', 'SERVICE_DISABLED', 'Routes API has not been used in project 123 before or it is disabled.', { service: 'routes.googleapis.com', consumer: 'projects/123' });
    const info = describeGoogleError(r.httpStatus, r.body);
    expect(info).toMatchObject({ httpStatus: 403, googleStatus: 'PERMISSION_DENIED', reason: 'SERVICE_DISABLED', service: 'routes.googleapis.com', keyProject: 'projects/123' });
    expect(info.hint).toMatch(/enable "Routes API"/i);
  });

  it('names a key whose API restriction leaves out the Routes API', () => {
    const r = refusal(403, 'PERMISSION_DENIED', 'API_KEY_SERVICE_BLOCKED', 'Requests to this API routes.googleapis.com method are blocked.');
    expect(describeGoogleError(r.httpStatus, r.body).hint).toMatch(/API restriction/i);
  });

  it('explains that an Android-restricted Maps key cannot be used from the server', () => {
    const r = refusal(403, 'PERMISSION_DENIED', 'API_KEY_ANDROID_APP_BLOCKED', 'Requests from this Android client application <empty> are blocked.');
    const info = describeGoogleError(r.httpStatus, r.body);
    expect(info.reason).toBe('API_KEY_ANDROID_APP_BLOCKED');
    expect(info.hint).toMatch(/server key/i);
  });

  it('names an invalid key, and a deleted or mistyped one is not blamed on the eco route option', () => {
    const r = refusal(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID', 'API key not valid. Please pass a valid API key.');
    const info = describeGoogleError(r.httpStatus, r.body);
    expect(info.reason).toBe('API_KEY_INVALID');
    expect(info.reason?.startsWith('API_KEY')).toBe(true);
    expect(info.hint).toMatch(/does not recognise/i);
  });

  it('copes with bodies that are not Google errors, and never includes a key', () => {
    expect(describeGoogleError(502, null)).toMatchObject({ httpStatus: 502, reason: null, message: null });
    expect(describeGoogleError(429, { error: { status: 'RESOURCE_EXHAUSTED' } }).hint).toMatch(/quota/i);
    expect(JSON.stringify(describeGoogleError(403, { error: { status: 'PERMISSION_DENIED' } }))).not.toMatch(/AIza/);
  });
});

describe('route-options configuration reporting', () => {
  const fn = read('supabase/functions/route-options/index.ts');

  it('says which secret is missing, without printing any value', () => {
    expect(fn).toContain("'[route-options] secrets'");
    expect(fn).toContain("'Live routing is not configured yet.'");
    expect(fn).toContain('GOOGLE_MAPS_API_KEY');
    expect(fn).toMatch(/set \(\$\{googleKey\.length\} chars\)/);
    expect(fn).not.toMatch(/console\.\w+\([^)]*\bkey\b[^)]*\)/);
  });

  it('logs Google\'s exact error, and trims pasted secrets', () => {
    expect(fn).toContain("'[route-options] Google Routes error'");
    expect(fn).toMatch(/\(Deno\.env\.get\('GOOGLE_MAPS_API_KEY'\) \?\? ''\)\.trim\(\)/);
  });

  it('the app logs the server detail and shows it first', () => {
    const client = read('src/services/functions.ts');
    expect(client).toContain("describeFunctionError('route-options', error)");
    expect(client).toContain('info.detail ?? info.message');
  });
});

describe('Maps SDK key (build time) vs routing key (server)', () => {
  const cfg = read('app.config.js');

  it('reads the Maps SDK key from the build environment, never the client bundle', () => {
    expect(cfg).toContain("process.env.GOOGLE_MAPS_API_KEY");
    expect(cfg).not.toContain('EXPO_PUBLIC_GOOGLE_MAPS_API_KEY');
  });
});
